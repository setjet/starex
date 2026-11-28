use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use starex_core::library::Library;
use starex_core::savedb::SaveDb;
use starex_core::settings::Settings;

/// Where Starex keeps its data: `%APPDATA%\Starex` on Windows.
pub struct Paths {
    pub root: PathBuf,
    pub library: PathBuf,
    pub settings: PathBuf,
    pub baselines: PathBuf,
    pub artwork: PathBuf,
    pub savedb: PathBuf,
}

/// `Starex`, or `Starex Test` for a private test build, which keeps a library of its own.
fn data_folder_name() -> &'static str {
    if starex_core::TEST_BUILD.is_some() {
        "Starex Test"
    } else {
        "Starex"
    }
}

impl Paths {
    fn new() -> Self {
        let root = std::env::var_os("STAREX_DATA_DIR")
            .map(PathBuf::from)
            .or_else(|| dirs::data_dir().map(|d| d.join(data_folder_name())))
            .unwrap_or_else(|| PathBuf::from(data_folder_name()));
        Self {
            library: root.join("library.json"),
            settings: root.join("settings.json"),
            baselines: root.join("baselines"),
            artwork: root.join("artwork"),
            savedb: root.join("save-db.json"),
            root,
        }
    }

    pub fn baseline(&self, game_id: &str) -> PathBuf {
        self.baselines.join(format!("{game_id}.json"))
    }

    pub fn artwork_dir(&self, game_id: &str) -> PathBuf {
        self.artwork.join(game_id)
    }

    /// Where a game's save backups are kept. They survive removing the game from the library.
    pub fn save_backups(&self, game_id: &str) -> PathBuf {
        self.root.join("saves").join(game_id)
    }

    /// Where a game's mods, and the game files they replace, are kept.
    pub fn mods(&self, game_id: &str) -> PathBuf {
        self.root.join("mods").join(game_id)
    }
}

/// Places games commonly keep their saves on this system, for save folder suggestions.
pub fn save_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Some(docs) = dirs::document_dir() {
        roots.push(docs.join("My Games"));
        roots.push(docs);
    }
    if let Some(home) = dirs::home_dir() {
        roots.push(home.join("Saved Games"));
        roots.push(home.join("AppData").join("LocalLow"));
        roots.push(home.join(".local").join("share"));
    }
    roots.extend(
        [dirs::data_dir(), dirs::data_local_dir(), dirs::config_dir()]
            .into_iter()
            .flatten(),
    );
    roots.sort();
    roots.dedup();
    roots.retain(|r| r.is_dir());
    roots
}

/// A game that is running, as far as Starex can tell.
pub struct Session {
    pub started_at: u64,
    pub stop: Arc<AtomicBool>,
}

pub struct AppState {
    pub paths: Paths,
    pub library: Mutex<Library>,
    pub settings: Mutex<Settings>,
    pub sessions: Mutex<HashMap<String, Session>>,
    /// Cancellation flags of running verifications and baselines, by game id.
    pub tasks: Mutex<HashMap<String, Arc<AtomicBool>>>,
    pub http: reqwest::Client,
    /// The save database, once loaded.
    pub savedb: Mutex<Option<Arc<SaveDb>>>,
    /// A game to start once the window is ready, from a shortcut or a `starex://` link.
    pub launch_request: Mutex<Option<String>>,
    /// Set while this version is blocked by the version policy: nothing can be played until it updates.
    pub block: Mutex<Option<crate::policy::Block>>,
    /// Steam games known to use Valve Anti-Cheat (or not), by app id, asked once per run.
    pub vac: Mutex<HashMap<u32, bool>>,
}

impl AppState {
    pub fn load() -> Result<Self, Box<dyn std::error::Error>> {
        let paths = Paths::new();
        std::fs::create_dir_all(&paths.artwork)?;
        std::fs::create_dir_all(&paths.baselines)?;
        let mut library = Library::open(&paths.library)?;
        // Games that got mods before mods were a choice per game keep them on. This runs once:
        // after that, the switch is the user's, and a game with mods they turned off stays off.
        let migrated = paths.root.join("mods-switch.done");
        if !migrated.exists() {
            let modded: Vec<String> = library
                .games()
                .iter()
                .filter(|g| {
                    !g.mods_enabled
                        && !starex_core::mods::list(&paths.mods(&g.id))
                            .unwrap_or_default()
                            .is_empty()
                })
                .map(|g| g.id.clone())
                .collect();
            for id in modded {
                if let Err(e) = library.update(&id, |g| g.mods_enabled = true) {
                    log::warn!("could not keep mods on for {id}: {e}");
                }
            }
            if let Err(e) = std::fs::write(&migrated, b"") {
                log::warn!("could not record that mods were kept on: {e}");
            }
        }
        let settings = Settings::load(&paths.settings);
        let http = reqwest::Client::builder()
            .user_agent(concat!("Starex/", env!("CARGO_PKG_VERSION")))
            .timeout(Duration::from_secs(30))
            .build()?;
        log::info!("data folder: {}", paths.root.display());
        Ok(Self {
            paths,
            library: Mutex::new(library),
            settings: Mutex::new(settings),
            sessions: Mutex::new(HashMap::new()),
            tasks: Mutex::new(HashMap::new()),
            http,
            savedb: Mutex::new(None),
            launch_request: Mutex::new(None),
            block: Mutex::new(None),
            vac: Mutex::new(HashMap::new()),
        })
    }

    pub fn library(&self) -> MutexGuard<'_, Library> {
        self.library.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn settings(&self) -> MutexGuard<'_, Settings> {
        self.settings.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn sessions(&self) -> MutexGuard<'_, HashMap<String, Session>> {
        self.sessions.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn tasks(&self) -> MutexGuard<'_, HashMap<String, Arc<AtomicBool>>> {
        self.tasks.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn savedb(&self) -> MutexGuard<'_, Option<Arc<SaveDb>>> {
        self.savedb.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn launch_request(&self) -> MutexGuard<'_, Option<String>> {
        self.launch_request.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn block(&self) -> MutexGuard<'_, Option<crate::policy::Block>> {
        self.block.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn vac(&self) -> MutexGuard<'_, HashMap<u32, bool>> {
        self.vac.lock().unwrap_or_else(|e| e.into_inner())
    }
}
