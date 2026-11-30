use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use starex_core::mods;

const API: &str = "https://api.github.com/repos";
static DOWNLOADS: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

#[derive(Debug, PartialEq, Eq)]
pub struct Project {
    pub owner: String,
    pub repo: String,
    pub tag: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Release {
    owner: String,
    repo: String,
    tag: String,
    name: String,
    published_at: Option<String>,
    prerelease: bool,
    assets: Vec<Asset>,
    install_dir: PathBuf,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Asset {
    name: String,
    size: u64,
}

#[derive(Deserialize)]
struct GithubRelease {
    tag_name: String,
    name: Option<String>,
    published_at: Option<String>,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    assets: Vec<Asset>,
}

pub fn default_install_dir() -> PathBuf {
    dirs::home_dir()
        .map(|home| home.join("Games"))
        .unwrap_or_else(|| PathBuf::from("Games"))
}

pub fn parse(link: &str) -> Result<Project, String> {
    let bad = || "Paste a GitHub link, like github.com/owner/project.".to_owned();
    let mut rest = link.trim();
    rest = rest.split(['?', '#']).next().unwrap_or_default();
    for prefix in ["https://", "http://"] {
        if let Some(r) = rest.strip_prefix(prefix) {
            rest = r;
        }
    }
    rest = rest.strip_prefix("www.").unwrap_or(rest);
    if let Some(r) = rest.strip_prefix("github.com/") {
        rest = r;
    } else if rest.contains("://") || rest.split('/').next().is_some_and(|host| host.contains('.')) {
        return Err(bad());
    }
    let parts: Vec<&str> = rest.split('/').filter(|p| !p.is_empty()).collect();
    let (Some(owner), Some(repo)) = (parts.first(), parts.get(1)) else {
        return Err(bad());
    };
    let repo = repo.strip_suffix(".git").unwrap_or(repo);
    let owner_ok = (1..=39).contains(&owner.len()) && owner.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    let repo_ok = (1..=100).contains(&repo.len())
        && repo != "."
        && repo != ".."
        && repo
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'));
    if !owner_ok || !repo_ok {
        return Err(bad());
    }
    let tag = match parts.get(2..5) {
        Some(["releases", "tag", tag]) => Some(decode(tag)),
        _ => None,
    };
    if tag.as_deref().is_some_and(|t| !tag_ok(t)) {
        return Err(bad());
    }
    Ok(Project {
        owner: (*owner).to_owned(),
        repo: repo.to_owned(),
        tag,
    })
}

fn tag_ok(tag: &str) -> bool {
    !tag.is_empty() && tag.len() <= 200 && !tag.contains("..") && !tag.chars().any(char::is_control)
}

fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && let Some(byte) = text.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok())
        {
            out.push(byte);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn encode(text: &str) -> String {
    text.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

fn installable(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".zip") || lower.ends_with(".7z")
}

fn nothing_to_install(assets: &[Asset]) -> String {
    let lower: Vec<String> = assets.iter().map(|a| a.name.to_ascii_lowercase()).collect();
    let split = |n: &str| {
        n.contains(".part")
            || n.rsplit('.')
                .next()
                .is_some_and(|ext| ext.len() == 3 && ext.chars().all(|c| c.is_ascii_digit()))
            || n.rsplit('.').next().is_some_and(|ext| {
                ext.len() == 3 && ext.starts_with('z') && ext[1..].chars().all(|c| c.is_ascii_digit())
            })
    };
    if lower.iter().any(|n| split(n)) {
        "This release is split into several parts, which Starex cannot install yet.".into()
    } else if lower.iter().any(|n| n.ends_with(".rar")) {
        "This release is a .rar file, which Starex cannot open yet.".into()
    } else {
        "This release has no .zip or .7z download to install. It may only have the source code.".into()
    }
}

pub async fn lookup(http: &reqwest::Client, link: &str) -> Result<Release, String> {
    let project = parse(link)?;
    let base = format!("{API}/{}/{}/releases", project.owner, project.repo);
    let url = match &project.tag {
        Some(tag) => format!("{base}/tags/{}", encode(tag)),
        None => format!("{base}?per_page=15"),
    };
    let response = http
        .get(&url)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await
        .map_err(|_| "GitHub could not be reached. Check your connection and try again.".to_owned())?;
    let status = response.status();
    if status == reqwest::StatusCode::NOT_FOUND {
        return Err(if project.tag.is_some() {
            "That release is not on GitHub anymore.".into()
        } else {
            "Starex could not find that project on GitHub. Check the link. Private projects cannot be installed.".into()
        });
    }
    if status == reqwest::StatusCode::FORBIDDEN || status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err("Wow, you're going too fast. Try again in a few minutes.".into());
    }
    let response = response
        .error_for_status()
        .map_err(|e| format!("GitHub answered with an error: {e}"))?;
    let releases: Vec<GithubRelease> = if project.tag.is_some() {
        vec![
            response
                .json()
                .await
                .map_err(|e| format!("GitHub sent an unexpected answer: {e}"))?,
        ]
    } else {
        response
            .json()
            .await
            .map_err(|e| format!("GitHub sent an unexpected answer: {e}"))?
    };
    let releases: Vec<GithubRelease> = releases.into_iter().filter(|r| !r.draft).collect();
    let Some(newest) = releases.first() else {
        return Err("This project has not published any downloads yet.".into());
    };
    let chosen = releases
        .iter()
        .find(|r| r.assets.iter().any(|a| installable(&a.name)))
        .ok_or_else(|| nothing_to_install(&newest.assets))?;
    Ok(Release {
        owner: project.owner,
        repo: project.repo,
        tag: chosen.tag_name.clone(),
        name: chosen
            .name
            .clone()
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| chosen.tag_name.clone()),
        published_at: chosen.published_at.clone(),
        prerelease: chosen.prerelease,
        assets: chosen.assets.iter().filter(|a| installable(&a.name)).cloned().collect(),
        install_dir: default_install_dir(),
    })
}

pub enum Step {
    Download { done: u64, total: u64 },
    Unpack,
}

pub struct Install {
    pub owner: String,
    pub repo: String,
    pub tag: String,
    pub asset: String,
    pub size: u64,
    pub parent: PathBuf,
}

fn folder_name(repo: &str) -> String {
    let cleaned: String = repo
        .chars()
        .map(|c| {
            if matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || c.is_control() {
                '-'
            } else {
                c
            }
        })
        .collect();
    let cleaned = cleaned.trim().trim_matches('.').to_owned();
    if cleaned.is_empty() { "Game".into() } else { cleaned }
}

fn free_folder(parent: &Path, name: &str) -> PathBuf {
    let first = parent.join(name);
    if !first.exists() {
        return first;
    }
    (2..)
        .map(|n| parent.join(format!("{name} {n}")))
        .find(|p| !p.exists())
        .unwrap_or(first)
}

fn write_problem(e: &io::Error) -> String {
    if matches!(e.raw_os_error(), Some(112 | 39 | 28)) || e.kind() == io::ErrorKind::StorageFull {
        "There is not enough free space on that drive for this game.".into()
    } else {
        format!("Starex could not save the download: {e}")
    }
}

const CANCELLED: &str = "The download was cancelled.";

pub async fn install(
    job: Install,
    cancel: std::sync::Arc<AtomicBool>,
    progress: impl Fn(Step) + Send + Sync + 'static,
) -> Result<PathBuf, String> {
    let parsed = parse(&format!("{}/{}", job.owner, job.repo))?;
    if !tag_ok(&job.tag) || !installable(&job.asset) || job.asset.contains(['/', '\\']) || job.asset.contains("..") {
        return Err("That download cannot be installed.".into());
    }
    if !job.parent.is_absolute() {
        return Err("Choose a folder to install the game in.".into());
    }
    fs::create_dir_all(&job.parent).map_err(|e| format!("Starex could not use that folder: {e}"))?;

    let folder = free_folder(&job.parent, &folder_name(&parsed.repo));
    let label = folder
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let ext = if job.asset.to_ascii_lowercase().ends_with(".7z") {
        "7z"
    } else {
        "zip"
    };
    let archive = job.parent.join(format!(".{label}.starex-download.{ext}"));
    let staging = job.parent.join(format!(".{label}.starex-unpack"));

    let cleanup = |all: bool| {
        let _ = fs::remove_file(&archive);
        let _ = fs::remove_dir_all(&staging);
        if all {
            let _ = fs::remove_dir_all(&folder);
        }
    };

    let url = format!(
        "https://github.com/{}/{}/releases/download/{}/{}",
        job.owner,
        job.repo,
        encode(&job.tag),
        encode(&job.asset)
    );
    let result = async {
        fetch(&url, job.size, &archive, &cancel, &|done, total| {
            progress(Step::Download { done, total })
        })
        .await?;
        progress(Step::Unpack);
        let (archive, staging, folder, cancel) = (archive.clone(), staging.clone(), folder.clone(), cancel.clone());
        tauri::async_runtime::spawn_blocking(move || unpack(&archive, &staging, &folder, &cancel))
            .await
            .map_err(|e| e.to_string())?
    }
    .await;

    match result {
        Ok(()) => {
            cleanup(false);
            remember(&folder);
            log::info!(
                "installed {}/{} {} into {}",
                job.owner,
                job.repo,
                job.tag,
                folder.display()
            );
            Ok(folder)
        }
        Err(e) => {
            cleanup(true);
            if cancel.load(Ordering::Relaxed) {
                Err(CANCELLED.into())
            } else {
                log::warn!("install from GitHub failed: {e}");
                Err(e)
            }
        }
    }
}

async fn fetch(
    url: &str,
    size: u64,
    to: &Path,
    cancel: &AtomicBool,
    progress: &(impl Fn(u64, u64) + Send + Sync),
) -> Result<(), String> {
    let http = reqwest::Client::builder()
        .user_agent(concat!("Starex/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())?;
    let response = http
        .get(url)
        .send()
        .await
        .map_err(|_| "GitHub could not be reached. Check your connection and try again.".to_owned())?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Err("That download is not on GitHub anymore.".into());
    }
    if response.status() == reqwest::StatusCode::FORBIDDEN
        || response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS
    {
        return Err("Wow, you're going too fast. Try again in a few minutes.".into());
    }
    let mut response = response
        .error_for_status()
        .map_err(|e| format!("GitHub answered with an error: {e}"))?;
    let total = response.content_length().unwrap_or(size);
    let mut file = File::create(to).map_err(|e| write_problem(&e))?;
    let mut done = 0u64;
    let mut last = Instant::now();
    progress(done, total);
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err(CANCELLED.into());
        }
        let chunk = response
            .chunk()
            .await
            .map_err(|_| "The download stopped. Check your connection and try again.".to_owned())?;
        let Some(chunk) = chunk else { break };
        file.write_all(&chunk).map_err(|e| write_problem(&e))?;
        done += chunk.len() as u64;
        if last.elapsed() >= Duration::from_millis(200) {
            last = Instant::now();
            progress(done, total);
        }
    }
    file.flush().map_err(|e| write_problem(&e))?;
    if total > 0 && done < total {
        return Err("The download stopped. Check your connection and try again.".into());
    }
    progress(done, total.max(done));
    Ok(())
}

fn unpack(archive: &Path, staging: &Path, folder: &Path, cancel: &AtomicBool) -> Result<(), String> {
    mods::unpack(archive, staging, cancel).map_err(|e| e.to_string())?;
    let _ = fs::remove_file(archive);
    let entries: Vec<PathBuf> = fs::read_dir(staging)
        .map_err(|e| format!("Could not read {}: {e}", staging.display()))?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.file_name().is_some_and(|n| n != "__MACOSX"))
        .collect();
    let source = match entries.as_slice() {
        [] => return Err("This download has no files in it.".into()),
        [only] if only.is_dir() => only.clone(),
        _ => staging.to_path_buf(),
    };
    fs::rename(&source, folder).map_err(|e| format!("Could not move {}: {e}", source.display()))?;
    Ok(())
}

fn remember(folder: &Path) {
    if let Ok(mut downloads) = DOWNLOADS.lock() {
        downloads.push(folder.to_path_buf());
    }
}

pub fn discard(folder: &Path) {
    let Ok(mut downloads) = DOWNLOADS.lock() else { return };
    let Some(at) = downloads.iter().position(|d| d == folder) else {
        return;
    };
    downloads.remove(at);
    if let Err(e) = fs::remove_dir_all(folder) {
        log::warn!("could not remove {}: {e}", folder.display());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project(owner: &str, repo: &str, tag: Option<&str>) -> Project {
        Project {
            owner: owner.into(),
            repo: repo.into(),
            tag: tag.map(Into::into),
        }
    }

    #[test]
    fn reads_github_links() {
        assert_eq!(parse("owner/game").unwrap(), project("owner", "game", None));
        assert_eq!(
            parse("  https://github.com/owner/game.git  ").unwrap(),
            project("owner", "game", None)
        );
        assert_eq!(
            parse("github.com/owner/game/releases").unwrap(),
            project("owner", "game", None)
        );
        assert_eq!(
            parse("https://www.github.com/owner/my.game/releases/tag/v1.2%2Bfix?x=1").unwrap(),
            project("owner", "my.game", Some("v1.2+fix"))
        );
        for bad in [
            "",
            "owner",
            "https://gitlab.com/owner/game",
            "example.com/a/b",
            "own er/game",
            "owner/..",
            "https://github.com/",
        ] {
            assert!(parse(bad).is_err(), "{bad} should be refused");
        }
    }

    #[test]
    fn explains_releases_it_cannot_install() {
        let asset = |name: &str| Asset {
            name: name.into(),
            size: 1,
        };
        assert!(installable("Game-Win64.ZIP") && installable("game.7z") && !installable("game.7z.001"));
        assert!(nothing_to_install(&[asset("game.7z.001"), asset("game.7z.002")]).contains("parts"));
        assert!(nothing_to_install(&[asset("game.part1.rar")]).contains("parts"));
        assert!(nothing_to_install(&[asset("game.rar")]).contains(".rar"));
        assert!(nothing_to_install(&[]).contains("source code"));
    }

    #[test]
    fn names_folders_safely() {
        assert_eq!(folder_name("my:game"), "my-game");
        assert_eq!(folder_name(".."), "Game");
        let dir = tempfile_dir();
        fs::create_dir_all(dir.join("game")).unwrap();
        assert_eq!(free_folder(&dir, "game"), dir.join("game 2"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn unpacks_one_folder_archives_without_the_extra_level() {
        let dir = tempfile_dir();
        let source = dir.join("download");
        fs::create_dir_all(source.join("Game v1")).unwrap();
        fs::write(source.join("Game v1").join("Game.exe"), b"MZ").unwrap();
        let folder = dir.join("Game");
        unpack(&source, &dir.join("staging"), &folder, &AtomicBool::new(false)).unwrap();
        assert!(folder.join("Game.exe").is_file());

        let flat = dir.join("flat");
        fs::create_dir_all(&flat).unwrap();
        fs::write(flat.join("Game.exe"), b"MZ").unwrap();
        fs::write(flat.join("data.pak"), b"").unwrap();
        let second = dir.join("Game 2");
        unpack(&flat, &dir.join("staging2"), &second, &AtomicBool::new(false)).unwrap();
        assert!(second.join("Game.exe").is_file() && second.join("data.pak").is_file());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn discards_only_its_own_downloads() {
        let dir = tempfile_dir();
        let mine = dir.join("mine");
        let other = dir.join("other");
        fs::create_dir_all(&mine).unwrap();
        fs::create_dir_all(&other).unwrap();
        DOWNLOADS.lock().unwrap().push(mine.clone());
        discard(&other);
        discard(&mine);
        assert!(!mine.exists() && other.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    fn tempfile_dir() -> PathBuf {
        use std::sync::atomic::AtomicUsize;
        static N: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "starex-github-{}-{}",
            std::process::id(),
            N.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }
}
