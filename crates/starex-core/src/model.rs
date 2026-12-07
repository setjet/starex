use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::antivirus::ScanSummary;
use crate::verify::{CheckStatus, VerifyMode};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Game {
    pub id: String,
    pub name: String,
    pub install_dir: PathBuf,
    pub executable: PathBuf,
    #[serde(default)]
    pub launch_args: String,
    #[serde(default)]
    pub working_dir: Option<PathBuf>,
    #[serde(default)]
    pub env: Vec<EnvVar>,
    #[serde(default)]
    pub artwork: Artwork,
    #[serde(default)]
    pub favorite: bool,
    pub added_at: u64,
    #[serde(default)]
    pub last_played: Option<u64>,
    #[serde(default)]
    pub playtime_secs: u64,
    #[serde(default)]
    pub sessions: u32,
    #[serde(default)]
    pub last_verification: Option<VerificationSummary>,
    #[serde(default)]
    pub save_dir: Option<PathBuf>,
    #[serde(default = "yes")]
    pub backup_saves: bool,
    #[serde(default)]
    pub last_scan: Option<ScanSummary>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub hidden: bool,
    #[serde(default)]
    pub history: Vec<PlaySession>,
    #[serde(default)]
    pub profiles: Vec<LaunchProfile>,
    #[serde(default)]
    pub active_profile: Option<String>,
    #[serde(default = "yes")]
    pub show_on_discord: bool,
    #[serde(default)]
    pub offline: bool,
    #[serde(default)]
    pub source: Option<StoreRef>,
    #[serde(default)]
    pub store_playtime: Option<StorePlaytime>,
    #[serde(default)]
    pub run_as_admin: bool,
    #[serde(default)]
    pub pre_launch: String,
    #[serde(default)]
    pub mods_enabled: bool,
    #[serde(default)]
    pub notes: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StorePlaytime {
    pub total_secs: Option<u64>,
    pub recent_secs: Option<u64>,
    pub last_played: Option<u64>,
    pub updated_at: u64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "camelCase")]
pub enum Store {
    Steam,
    Epic,
    Gog,
    Xbox,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StoreRef {
    pub store: Store,
    pub id: String,
}

pub const MAX_HISTORY: usize = 500;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PlaySession {
    pub start: u64,
    pub end: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LaunchProfile {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub launch_args: String,
    #[serde(default)]
    pub executable: Option<PathBuf>,
    #[serde(default)]
    pub env: Vec<EnvVar>,
}

impl Game {
    pub fn with_profile(&self, profile_id: Option<&str>) -> Game {
        let mut game = self.clone();
        let Some(profile) = profile_id.and_then(|id| self.profiles.iter().find(|p| p.id == id)) else {
            return game;
        };
        game.launch_args = profile.launch_args.clone();
        if let Some(exe) = &profile.executable {
            game.executable = exe.clone();
        }
        for var in &profile.env {
            game.env.retain(|v| v.key != var.key);
            game.env.push(var.clone());
        }
        game
    }
}

fn yes() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EnvVar {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Artwork {
    pub banner: Option<PathBuf>,
    pub cover: Option<PathBuf>,
    pub logo: Option<PathBuf>,
    pub icon: Option<PathBuf>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ArtworkKind {
    Banner,
    Cover,
    Logo,
    Icon,
}

impl ArtworkKind {
    pub const ALL: [ArtworkKind; 4] = [Self::Banner, Self::Cover, Self::Logo, Self::Icon];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Banner => "banner",
            Self::Cover => "cover",
            Self::Logo => "logo",
            Self::Icon => "icon",
        }
    }
}

impl Artwork {
    pub fn get(&self, kind: ArtworkKind) -> Option<&PathBuf> {
        match kind {
            ArtworkKind::Banner => self.banner.as_ref(),
            ArtworkKind::Cover => self.cover.as_ref(),
            ArtworkKind::Logo => self.logo.as_ref(),
            ArtworkKind::Icon => self.icon.as_ref(),
        }
    }

    pub fn set(&mut self, kind: ArtworkKind, path: Option<PathBuf>) {
        let slot = match kind {
            ArtworkKind::Banner => &mut self.banner,
            ArtworkKind::Cover => &mut self.cover,
            ArtworkKind::Logo => &mut self.logo,
            ArtworkKind::Icon => &mut self.icon,
        };
        *slot = path;
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VerificationSummary {
    pub at: u64,
    pub mode: VerifyMode,
    pub status: CheckStatus,
    pub files_checked: u64,
    pub missing: u64,
    pub modified: u64,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewGame {
    pub name: String,
    pub install_dir: PathBuf,
    pub executable: PathBuf,
    #[serde(default)]
    pub launch_args: String,
    #[serde(default)]
    pub source: Option<StoreRef>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GamePatch {
    pub name: Option<String>,
    pub executable: Option<PathBuf>,
    pub launch_args: Option<String>,
    #[serde(default, with = "double_option")]
    pub working_dir: Option<Option<PathBuf>>,
    pub env: Option<Vec<EnvVar>>,
    pub favorite: Option<bool>,
    #[serde(default, with = "double_option")]
    pub save_dir: Option<Option<PathBuf>>,
    pub backup_saves: Option<bool>,
    pub tags: Option<Vec<String>>,
    pub hidden: Option<bool>,
    pub profiles: Option<Vec<LaunchProfile>>,
    #[serde(default, with = "double_option")]
    pub active_profile: Option<Option<String>>,
    pub show_on_discord: Option<bool>,
    pub run_as_admin: Option<bool>,
    pub pre_launch: Option<String>,
    pub notes: Option<String>,
}

mod double_option {
    use serde::{Deserialize, Deserializer};

    pub fn deserialize<'de, D, T>(de: D) -> Result<Option<Option<T>>, D::Error>
    where
        D: Deserializer<'de>,
        T: Deserialize<'de>,
    {
        Option::<T>::deserialize(de).map(Some)
    }
}
