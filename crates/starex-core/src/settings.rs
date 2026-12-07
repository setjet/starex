use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::Result;
use crate::util::{read_json, write_json_atomic};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum LaunchBehavior {
    KeepOpen,
    #[default]
    Minimize,
    Hide,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum Backdrop {
    #[default]
    None,
    Aurora,
    Game,
    Custom,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum Accent {
    #[default]
    Blue,
    Violet,
    Pink,
    Green,
    Orange,
    White,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    System,
    #[default]
    Dark,
    Light,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum LibrarySort {
    #[default]
    Recent,
    Name,
    Playtime,
    Size,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub launch_behavior: LaunchBehavior,
    pub restore_on_exit: bool,
    pub verify_before_launch: bool,
    pub auto_download_updates: bool,
    pub library_sort: LibrarySort,
    pub auto_artwork: bool,
    pub steamgriddb_key: String,
    pub reduce_motion: bool,
    pub scan_new_games: bool,
    pub wine_path: String,
    pub save_database: bool,
    pub cloud_backup_dir: String,
    pub discord_presence: bool,
    pub discord_app_id: String,
    pub close_to_tray: bool,
    pub start_with_system: bool,
    pub global_shortcut: String,
    pub backdrop: Backdrop,
    pub backdrop_image: String,
    pub backdrop_strength: u8,
    pub accent: Accent,
    pub theme: Theme,
    pub launch_animation: bool,
    pub update_animation: bool,
    pub welcome_seen: bool,
    pub steam_api_key: String,
    pub steam_id: String,
    pub auto_import_stores: bool,
    pub removed_store_games: Vec<String>,
    pub language: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            launch_behavior: LaunchBehavior::default(),
            restore_on_exit: true,
            verify_before_launch: false,
            auto_download_updates: true,
            library_sort: LibrarySort::default(),
            auto_artwork: true,
            steamgriddb_key: String::new(),
            reduce_motion: false,
            scan_new_games: true,
            wine_path: String::new(),
            save_database: true,
            cloud_backup_dir: String::new(),
            discord_presence: true,
            discord_app_id: String::new(),
            close_to_tray: false,
            start_with_system: false,
            global_shortcut: if crate::TEST_BUILD.is_some() {
                String::new()
            } else {
                "Alt+Shift+S".to_owned()
            },
            backdrop: Backdrop::None,
            backdrop_image: String::new(),
            backdrop_strength: 60,
            accent: Accent::Blue,
            theme: Theme::Dark,
            launch_animation: true,
            update_animation: true,
            welcome_seen: false,
            steam_api_key: String::new(),
            steam_id: String::new(),
            auto_import_stores: false,
            removed_store_games: Vec::new(),
            language: "en".to_owned(),
        }
    }
}

impl Settings {
    pub fn load(path: &Path) -> Self {
        match read_json::<Settings>(path) {
            Ok(Some(settings)) => settings,
            Ok(None) => Self::default(),
            Err(err) => {
                log::warn!("using default settings: {err}");
                Self::default()
            }
        }
    }

    pub fn save(&self, path: &Path) -> Result<()> {
        write_json_atomic(path, self)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn partial_files_keep_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, br#"{ "launchBehavior": "hide", "futureField": 1 }"#).unwrap();
        let s = Settings::load(&path);
        assert_eq!(s.launch_behavior, LaunchBehavior::Hide);
        assert!(s.restore_on_exit);
        s.save(&path).unwrap();
        assert_eq!(Settings::load(&path), s);
    }
}
