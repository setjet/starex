use std::fs;
use std::path::Path;
use std::time::Duration;

use base64::Engine;
use minisign_verify::{PublicKey, Signature};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::UpdaterExt;

use crate::state::AppState;

const POLICY_URL: &str = "https://raw.githubusercontent.com/setjet/starex/main/policy.json";
const CACHE: &str = "version-policy.json";
const CHECK_EVERY: Duration = Duration::from_secs(4 * 60 * 60);

pub const POLICY_EVENT: &str = "starex://version-policy";
pub const UPDATE_PROGRESS_EVENT: &str = "starex://update-progress";

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Policy {
    pub serial: u64,
    pub minimum_version: Option<String>,
    pub blocked: Vec<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Block {
    pub message: String,
    pub update_ready: bool,
}

fn active() -> bool {
    if starex_core::TEST_BUILD.is_some() {
        return false;
    }
    !cfg!(debug_assertions) || std::env::var_os("STAREX_POLICY_URL").is_some()
}

fn policy_url() -> String {
    std::env::var("STAREX_POLICY_URL").unwrap_or_else(|_| POLICY_URL.to_owned())
}

pub fn start(app: &AppHandle) {
    if !active() {
        return;
    }
    let state = app.state::<AppState>();
    let message = match kept(app) {
        Kept::Genuine(policy) => blocks(&policy, app),
        Kept::Tampered => Some(DEFAULT_MESSAGE.to_owned()),
        Kept::Nothing => None,
    };
    if let Some(message) = message {
        *state.block() = Some(Block {
            message,
            update_ready: false,
        });
    }
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("version-policy".into())
        .spawn(move || {
            loop {
                tauri::async_runtime::block_on(refresh(&app));
                std::thread::sleep(CHECK_EVERY);
            }
        });
    if let Err(e) = spawned {
        log::warn!("could not start the version policy check: {e}");
    }
}

pub async fn refresh(app: &AppHandle) -> Option<Block> {
    if !active() {
        return None;
    }
    let state = app.state::<AppState>();
    let fetched = fetch(app).await;
    let message = match (fetched, kept(app)) {
        (Some((published, _, _)), Kept::Genuine(kept)) if published.serial < kept.serial => blocks(&kept, app),
        (Some((published, raw, sig)), _) => {
            save(app, &raw, &sig);
            blocks(&published, app)
        }
        (None, Kept::Genuine(kept)) => blocks(&kept, app),
        (None, Kept::Tampered) => Some(DEFAULT_MESSAGE.to_owned()),
        (None, Kept::Nothing) => None,
    };
    let block = match message {
        None => None,
        Some(message) => match updater(app) {
            Ok(updater) => match updater.check().await {
                Ok(Some(_)) => Some(Block {
                    message,
                    update_ready: true,
                }),
                Ok(None) => {
                    log::warn!("the version policy blocks this version, but no newer version exists");
                    None
                }
                Err(e) => {
                    log::info!("could not check for the required update: {e}");
                    Some(Block {
                        message,
                        update_ready: false,
                    })
                }
            },
            Err(e) => {
                log::warn!("the updater is not available: {e}");
                Some(Block {
                    message,
                    update_ready: false,
                })
            }
        },
    };
    let changed = *state.block() != block;
    *state.block() = block.clone();
    if changed {
        log::info!(
            "version policy: {}",
            if block.is_some() { "update required" } else { "no block" }
        );
    }
    let _ = app.emit(POLICY_EVENT, &block);
    block
}

fn blocks(policy: &Policy, app: &AppHandle) -> Option<String> {
    let v = &app.package_info().version;
    let current = (v.major, v.minor, v.patch);
    let below_minimum = policy
        .minimum_version
        .as_deref()
        .and_then(parse_version)
        .is_some_and(|min| current < min);
    let listed = policy
        .blocked
        .iter()
        .filter_map(|b| parse_version(b))
        .any(|b| b == current);
    (below_minimum || listed).then(|| {
        let message = policy.message.trim();
        if message.is_empty() {
            DEFAULT_MESSAGE.to_owned()
        } else {
            message.to_owned()
        }
    })
}

const DEFAULT_MESSAGE: &str =
    "This version of Starex can no longer be used. We know this is not ideal and apologise for the inconvenience.";

fn parse_version(text: &str) -> Option<(u64, u64, u64)> {
    let core = text.trim().trim_start_matches('v');
    let core = core.split(['-', '+']).next()?;
    let mut parts = core.split('.').map(|p| p.parse::<u64>().ok());
    let version = (parts.next()??, parts.next()??, parts.next()??);
    parts.next().is_none().then_some(version)
}

async fn fetch(app: &AppHandle) -> Option<(Policy, Vec<u8>, Vec<u8>)> {
    let http = &app.state::<AppState>().http;
    let url = policy_url();
    let get = |url: String| async move {
        let response = http.get(&url).timeout(Duration::from_secs(15)).send().await.ok()?;
        if !response.status().is_success() {
            return None;
        }
        response.bytes().await.ok().map(|b| b.to_vec())
    };
    let raw = get(url.clone()).await?;
    let sig = get(format!("{url}.sig")).await?;
    match verify(app, &raw, &sig) {
        Some(policy) => Some((policy, raw, sig)),
        None => {
            log::warn!("the published version policy is not signed with Starex's key; ignored");
            None
        }
    }
}

fn verify(app: &AppHandle, raw: &[u8], sig: &[u8]) -> Option<Policy> {
    let key = public_key(app)?;
    verify_with(&key, raw, sig)
}

fn verify_with(key: &PublicKey, raw: &[u8], sig: &[u8]) -> Option<Policy> {
    let b64 = base64::engine::general_purpose::STANDARD;
    let text = String::from_utf8(b64.decode(String::from_utf8_lossy(sig).trim()).ok()?).ok()?;
    let signature = Signature::decode(&text).ok()?;
    key.verify(raw, &signature, true).ok()?;
    serde_json::from_slice(raw).ok()
}

fn public_key(app: &AppHandle) -> Option<PublicKey> {
    let b64 = app.config().plugins.0.get("updater")?.get("pubkey")?.as_str()?;
    let text = String::from_utf8(base64::engine::general_purpose::STANDARD.decode(b64).ok()?).ok()?;
    PublicKey::decode(&text).ok()
}

enum Kept {
    Nothing,
    Genuine(Policy),
    Tampered,
}

fn kept(app: &AppHandle) -> Kept {
    let root = &app.state::<AppState>().paths.root;
    let raw = fs::read(root.join(CACHE));
    let sig = fs::read(root.join(format!("{CACHE}.sig")));
    match (raw, sig) {
        (Err(_), Err(_)) => Kept::Nothing,
        (Ok(raw), Ok(sig)) => verify(app, &raw, &sig).map_or(Kept::Tampered, Kept::Genuine),
        _ => Kept::Tampered,
    }
}

fn save(app: &AppHandle, raw: &[u8], sig: &[u8]) {
    let root: &Path = &app.state::<AppState>().paths.root;
    let write = |name: String, bytes: &[u8]| {
        let tmp = root.join(format!("{name}.tmp"));
        fs::write(&tmp, bytes).and_then(|_| fs::rename(&tmp, root.join(&name)))
    };
    if let Err(e) = write(format!("{CACHE}.sig"), sig).and_then(|_| write(CACHE.to_owned(), raw)) {
        log::warn!("could not keep the version policy: {e}");
    }
}

fn updater(app: &AppHandle) -> Result<tauri_plugin_updater::Updater, String> {
    let mut builder = app.updater_builder();
    if cfg!(debug_assertions)
        && let Ok(url) = std::env::var("STAREX_UPDATE_URL")
    {
        let url = tauri::Url::parse(&url).map_err(|e| e.to_string())?;
        builder = builder.endpoints(vec![url]).map_err(|e| e.to_string())?;
    }
    builder.build().map_err(|e| e.to_string())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateProgress {
    received: u64,
    total: Option<u64>,
}

pub async fn install(app: &AppHandle) -> Result<(), String> {
    let update = updater(app)?
        .check()
        .await
        .map_err(|e| format!("Starex could not reach the update server. Check your connection and try again. ({e})"))?
        .ok_or("No newer version is available yet. Try again in a little while.")?;
    let mut received = 0u64;
    let emitter = app.clone();
    update
        .download_and_install(
            move |chunk, total| {
                received += chunk as u64;
                let _ = emitter.emit(UPDATE_PROGRESS_EVENT, UpdateProgress { received, total });
            },
            || {},
        )
        .await
        .map_err(|e| format!("The update could not be installed. Try again. ({e})"))?;
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_versions() {
        assert_eq!(parse_version("0.2.3"), Some((0, 2, 3)));
        assert_eq!(parse_version(" v1.10.0 "), Some((1, 10, 0)));
        assert_eq!(parse_version("0.3.0-beta.1"), Some((0, 3, 0)));
        assert_eq!(parse_version("0.2"), None);
        assert_eq!(parse_version("0.2.3.4"), None);
        assert_eq!(parse_version("nope"), None);
    }

    #[test]
    fn reads_policies_with_missing_fields() {
        let p: Policy = serde_json::from_str(r#"{"serial": 3, "blocked": ["0.2.1"]}"#).unwrap();
        assert_eq!(p.serial, 3);
        assert_eq!(p.minimum_version, None);
        assert_eq!(p.blocked, ["0.2.1"]);
    }

    #[test]
    fn rejects_unsigned_and_tampered_policies() {
        let pubkey = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDIzRjA2QkQ3REVGNUMzOUEKUldTYXcvWGUxMnZ3STBjM2F6TnBUZStnNnZYWEFnN0NMNmRHd1JNb1ZoZWIxek1MSEI2YWtiRDcK";
        let text = String::from_utf8(base64::engine::general_purpose::STANDARD.decode(pubkey).unwrap()).unwrap();
        let key = PublicKey::decode(&text).unwrap();
        let raw = br#"{"serial": 1, "minimumVersion": "9.9.9"}"#;
        assert_eq!(verify_with(&key, raw, b""), None, "no signature");
        assert_eq!(verify_with(&key, raw, b"not base64 at all"), None, "garbage signature");
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
        if let (Ok(raw), Ok(sig)) = (
            fs::read(root.join("policy.json")),
            fs::read(root.join("policy.json.sig")),
        ) {
            assert!(
                verify_with(&key, &raw, &sig).is_some(),
                "the published policy must verify"
            );
            let mut tampered = raw.clone();
            tampered.push(b' ');
            assert_eq!(verify_with(&key, &tampered, &sig), None);
        }
    }
}
