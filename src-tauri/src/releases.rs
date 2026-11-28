//! Release notes for the changelog, read from Starex's GitHub releases.

use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

const API: &str = "https://api.github.com/repos/setjet/starex/releases?per_page=30";
/// The last list GitHub sent, in the data folder, shown when GitHub can't be reached.
const KEPT: &str = "changelog.json";

#[derive(Deserialize)]
struct GithubRelease {
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    html_url: String,
    published_at: Option<String>,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
}

/// One published version, newest first.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Release {
    version: String,
    name: String,
    notes: String,
    url: String,
    /// RFC 3339, as GitHub sends it.
    published_at: Option<String>,
    prerelease: bool,
}

/// Every published release of Starex, newest first. An empty list when there are none yet.
/// Each good answer is kept in `data_dir`; when GitHub can't be reached or is limiting
/// requests, the kept list is shown instead of an error.
pub async fn fetch(http: &reqwest::Client, data_dir: &Path) -> Result<Vec<Release>, String> {
    let kept = data_dir.join(KEPT);
    match fetch_fresh(http).await {
        Ok(releases) => {
            if let Ok(json) = serde_json::to_vec(&releases) {
                let _ = fs::write(&kept, json);
            }
            Ok(releases)
        }
        Err(error) => fs::read(&kept)
            .ok()
            .and_then(|raw| serde_json::from_slice(&raw).ok())
            .ok_or(error),
    }
}

async fn fetch_fresh(http: &reqwest::Client) -> Result<Vec<Release>, String> {
    let response = http
        .get(API)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await
        .map_err(|_| "GitHub could not be reached. Check your connection and try again.".to_owned())?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(Vec::new());
    }
    if response.status() == reqwest::StatusCode::FORBIDDEN
        || response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS
    {
        return Err("GitHub is limiting requests right now. Try again in a few minutes.".into());
    }
    let releases: Vec<GithubRelease> = response
        .error_for_status()
        .map_err(|e| format!("GitHub answered with an error: {e}"))?
        .json()
        .await
        .map_err(|e| format!("GitHub sent an unexpected answer: {e}"))?;

    Ok(releases
        .into_iter()
        .filter(|r| !r.draft)
        .map(|r| Release {
            version: r.tag_name.trim_start_matches('v').to_owned(),
            name: r.name.unwrap_or_default(),
            notes: r.body.unwrap_or_default(),
            url: r.html_url,
            published_at: r.published_at,
            prerelease: r.prerelease,
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A client whose every request fails, as if offline.
    fn offline() -> reqwest::Client {
        reqwest::Client::builder()
            .proxy(reqwest::Proxy::all("http://127.0.0.1:9").unwrap())
            .build()
            .unwrap()
    }

    #[test]
    fn shows_the_kept_changelog_when_github_cannot_be_reached() {
        let dir = std::env::temp_dir().join(format!("starex-changelog-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let kept = vec![Release {
            version: "0.3.0".into(),
            name: "Starex v0.3.0".into(),
            notes: "### Features\n* mods".into(),
            url: "https://github.com/setjet/starex/releases/tag/v0.3.0".into(),
            published_at: Some("2026-11-28T23:20:00Z".into()),
            prerelease: false,
        }];
        fs::write(dir.join(KEPT), serde_json::to_vec(&kept).unwrap()).unwrap();

        let shown = tauri::async_runtime::block_on(fetch(&offline(), &dir)).unwrap();
        assert_eq!(shown.len(), 1);
        assert_eq!(shown[0].version, "0.3.0");

        fs::remove_file(dir.join(KEPT)).unwrap();
        assert!(tauri::async_runtime::block_on(fetch(&offline(), &dir)).is_err());
        let _ = fs::remove_dir_all(&dir);
    }
}
