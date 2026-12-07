use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use starex_core::model::Game;
use starex_core::savedb::{self, Places, SaveDb};
use starex_core::saves;
use tauri::{AppHandle, Manager};

use crate::state::AppState;

const MAX_AGE_SECS: u64 = 7 * 24 * 60 * 60;

static SYNCING: Mutex<()> = Mutex::new(());

pub async fn get(app: &AppHandle) -> Option<Arc<SaveDb>> {
    let state = app.state::<AppState>();
    if !state.settings().save_database {
        return None;
    }
    if let Some(db) = state.savedb().clone()
        && !db.is_stale(MAX_AGE_SECS)
    {
        return Some(db);
    }
    let path = state.paths.savedb.clone();
    let on_disk = tauri::async_runtime::spawn_blocking({
        let path = path.clone();
        move || SaveDb::load(&path)
    })
    .await
    .ok()
    .flatten();
    if let Some(db) = on_disk
        && !db.is_stale(MAX_AGE_SECS)
    {
        let db = Arc::new(db);
        *state.savedb() = Some(db.clone());
        return Some(db);
    }
    match download(&state.http, &path).await {
        Ok(db) => {
            let db = Arc::new(db);
            *state.savedb() = Some(db.clone());
            Some(db)
        }
        Err(e) => {
            log::warn!("save database not updated: {e}");
            let old = SaveDb::load(&path).map(Arc::new);
            *state.savedb() = old.clone();
            old
        }
    }
}

async fn download(http: &reqwest::Client, target: &Path) -> Result<SaveDb, String> {
    log::info!("downloading the save database");
    let bytes = http
        .get(savedb::MANIFEST_URL)
        .timeout(std::time::Duration::from_secs(120))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| e.to_string())?
        .bytes()
        .await
        .map_err(|e| e.to_string())?;
    let target = target.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        let db = SaveDb::from_manifest_for_this_os(bytes.as_ref()).map_err(|e| e.to_string())?;
        db.save(&target).map_err(|e| e.to_string())?;
        log::info!("save database ready: {} games", db.games.len());
        Ok(db)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn places(game: &Game) -> Places {
    let home = dirs::home_dir();
    Places {
        install_dir: game.install_dir.clone(),
        app_data: dirs::data_dir(),
        local_app_data: dirs::data_local_dir(),
        documents: dirs::document_dir(),
        public: std::env::var_os("PUBLIC").map(PathBuf::from),
        program_data: std::env::var_os("ProgramData").map(PathBuf::from),
        windows: std::env::var_os("SystemRoot").map(PathBuf::from),
        xdg_data: dirs::data_dir().filter(|_| cfg!(target_os = "linux")),
        xdg_config: dirs::config_dir().filter(|_| cfg!(target_os = "linux")),
        user_name: std::env::var("USERNAME").or_else(|_| std::env::var("USER")).ok(),
        home,
    }
}

pub fn save_dirs(db: &SaveDb, game: &Game) -> Vec<PathBuf> {
    let places = places(game);
    let mut found: Vec<PathBuf> = db
        .lookup(&game.name, &game.install_dir)
        .iter()
        .filter_map(|template| savedb::expand(template, &places))
        .collect();
    found.dedup();
    found
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    pub at: u64,
    pub pushed: usize,
    pub pulled: usize,
    pub error: Option<String>,
}

fn cloud_folder(app: &AppHandle) -> Option<PathBuf> {
    let cloud = app.state::<AppState>().settings().cloud_backup_dir.trim().to_owned();
    (!cloud.is_empty()).then(|| PathBuf::from(cloud))
}

fn game_folder(cloud: &Path, game: &Game) -> PathBuf {
    cloud.join("Starex saves").join(saves::folder_name(&game.name))
}

fn shares_name(games: &[Game], game: &Game) -> bool {
    let key = saves::folder_name(&game.name).to_lowercase();
    games.iter().any(|other| {
        other.id != game.id && other.source.is_none() && saves::folder_name(&other.name).to_lowercase() == key
    })
}

pub fn sync_game(app: &AppHandle, game: &Game) {
    let Some(cloud) = cloud_folder(app) else { return };
    let _turn = SYNCING.lock().unwrap_or_else(|e| e.into_inner());
    if !cloud.is_dir() {
        log::warn!("the save sync folder is missing: {}", cloud.display());
        return;
    }
    let state = app.state::<AppState>();
    if shares_name(state.library().games(), game) {
        log::warn!(
            "{} shares its name with another game, so its saves were not synced",
            game.name
        );
        return;
    }
    match saves::sync(&state.paths.save_backups(&game.id), &game_folder(&cloud, game)) {
        Ok(counts) if counts.pushed + counts.pulled > 0 => log::info!(
            "synced saves of {}: {} sent, {} received",
            game.name,
            counts.pushed,
            counts.pulled
        ),
        Ok(_) => {}
        Err(e) => log::warn!("could not sync the saves of {}: {e}", game.name),
    }
}

pub fn sync_all(app: &AppHandle) -> Option<SyncStatus> {
    let cloud = cloud_folder(app)?;
    let _turn = SYNCING.lock().unwrap_or_else(|e| e.into_inner());
    let state = app.state::<AppState>();
    let mut status = SyncStatus {
        at: starex_core::now_secs(),
        ..Default::default()
    };
    if !cloud.is_dir() {
        status.error = Some("The sync folder was not found. Check that the drive is connected.".into());
    } else {
        let games: Vec<Game> = state
            .library()
            .games()
            .iter()
            .filter(|g| g.source.is_none())
            .cloned()
            .collect();
        for game in &games {
            if shares_name(&games, game) {
                log::warn!(
                    "{} shares its name with another game, so its saves were not synced",
                    game.name
                );
                status.error = Some(format!(
                    "Two games are called {}, so their saves were not synced. Rename one of them.",
                    game.name
                ));
                continue;
            }
            match saves::sync(&state.paths.save_backups(&game.id), &game_folder(&cloud, game)) {
                Ok(counts) => {
                    status.pushed += counts.pushed;
                    status.pulled += counts.pulled;
                }
                Err(e) => {
                    log::warn!("could not sync the saves of {}: {e}", game.name);
                    status.error = Some(e.to_string());
                }
            }
        }
        log::info!("save sync: {} sent, {} received", status.pushed, status.pulled);
    }
    *state.save_sync() = Some(status.clone());
    Some(status)
}
