use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};
use walkdir::WalkDir;

use crate::antivirus::ScanSummary;
use crate::pe::Arch;
use crate::util::{now_secs, read_json, write_json_atomic};
use crate::{Error, Result};

const LIST: &str = "mods.json";
const DEPLOYMENT: &str = "deployment.json";
const ORIGINALS: &str = "originals";
const FILES: &str = "files";
const FILE_LIST: &str = "files.json";

const MAX_UNPACKED: u64 = 64 * 1024 * 1024 * 1024;
const MAX_ENTRIES: usize = 250_000;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ModKind {
    Bepinex,
    Pak,
    Asi,
    Loader,
    Files,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Mod {
    pub id: String,
    pub name: String,
    pub kind: ModKind,
    pub enabled: bool,
    pub added_at: u64,
    pub target: String,
    pub files: u64,
    pub bytes: u64,
    #[serde(default)]
    pub scan: Option<ScanSummary>,
    #[serde(default)]
    pub game_stamp: Option<GameStamp>,
    #[serde(default)]
    pub last_launch: Option<LaunchResult>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum LaunchOutcome {
    Worked,
    Crashed,
    FailedToLoad,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LaunchResult {
    pub at: u64,
    pub outcome: LaunchOutcome,
    #[serde(default)]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SessionEnd {
    Worked,
    Crashed,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Suspect {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GameStamp {
    pub size: u64,
    pub modified: u64,
    pub blake3: String,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum WarningKind {
    MissingLoader,
    WrongBuild,
    GameUpdated,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModWarning {
    pub kind: WarningKind,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Overlap {
    pub mod_id: String,
    pub name: String,
    pub files: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModEntry {
    #[serde(flatten)]
    pub info: Mod,
    pub overrides: Vec<Overlap>,
    pub overridden_by: Vec<Overlap>,
    pub replaces: u64,
    pub warnings: Vec<ModWarning>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct ModList {
    mods: Vec<Mod>,
    #[serde(default)]
    untested: Vec<String>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct Deployment {
    files: BTreeMap<String, Deployed>,
    dirs: BTreeSet<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Deployed {
    path: String,
    mod_id: String,
    backed_up: bool,
}

pub struct GameLayout<'a> {
    pub root: &'a Path,
    pub executable: &'a Path,
}

impl GameLayout<'_> {
    fn exe_dir(&self) -> String {
        self.executable
            .parent()
            .and_then(|dir| dir.strip_prefix(self.root).ok())
            .map(slashes)
            .unwrap_or_default()
    }

    fn is_unity(&self) -> bool {
        let exe_dir = self.executable.parent().unwrap_or(self.root);
        [self.root, exe_dir].iter().any(|dir| {
            dir.join("UnityPlayer.dll").is_file()
                || fs::read_dir(dir).into_iter().flatten().flatten().any(|e| {
                    e.path().is_dir() && e.file_name().to_string_lossy().to_ascii_lowercase().ends_with("_data")
                })
        })
    }

    fn paks_dir(&self) -> Option<String> {
        WalkDir::new(self.root)
            .min_depth(2)
            .max_depth(4)
            .into_iter()
            .flatten()
            .filter(|e| e.file_type().is_dir() && e.file_name().eq_ignore_ascii_case("Paks"))
            .map(|e| e.into_path())
            .filter(|p| {
                p.parent()
                    .and_then(|c| c.file_name())
                    .is_some_and(|n| n.eq_ignore_ascii_case("Content"))
            })
            .filter_map(|p| p.strip_prefix(self.root).ok().map(slashes))
            .find(|rel| !rel.to_ascii_lowercase().starts_with("engine/"))
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Placement {
    pub kind: ModKind,
    pub target: String,
    pub from: PathBuf,
}

pub fn unpack(source: &Path, dest: &Path, cancel: &AtomicBool) -> Result<()> {
    fs::create_dir_all(dest).map_err(|e| Error::io("create", dest, e))?;
    if source.is_dir() {
        return copy_folder(source, dest, cancel);
    }
    let ext = source
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "zip" => unzip(source, dest, cancel),
        "7z" => un7z(source, dest, cancel),
        "rar" => Err(Error::invalid(
            "Starex cannot open .rar files yet. Extract it, then add the folder.",
        )),
        _ => Err(Error::invalid("Choose a .zip or .7z file, or a folder.")),
    }
}

fn copy_folder(source: &Path, dest: &Path, cancel: &AtomicBool) -> Result<()> {
    let mut total = 0u64;
    for (count, entry) in WalkDir::new(source).min_depth(1).into_iter().enumerate() {
        if cancel.load(Ordering::Relaxed) {
            return Err(cancelled());
        }
        if count > MAX_ENTRIES {
            return Err(too_big());
        }
        let entry = entry.map_err(|e| {
            let path = e.path().unwrap_or(source).to_path_buf();
            Error::io("read", &path, e.into())
        })?;
        let rel = entry.path().strip_prefix(source).unwrap_or(entry.path());
        let target = dest.join(rel);
        if entry.file_type().is_dir() {
            fs::create_dir_all(&target).map_err(|e| Error::io("create", &target, e))?;
        } else if entry.file_type().is_file() {
            total += entry.metadata().map(|m| m.len()).unwrap_or(0);
            if total > MAX_UNPACKED {
                return Err(too_big());
            }
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent).map_err(|e| Error::io("create", parent, e))?;
            }
            fs::copy(entry.path(), &target).map_err(|e| Error::io("copy", entry.path(), e))?;
        }
    }
    Ok(())
}

fn unzip(source: &Path, dest: &Path, cancel: &AtomicBool) -> Result<()> {
    let file = File::open(source).map_err(|e| Error::io("open", source, e))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| unreadable(source, e))?;
    if archive.len() > MAX_ENTRIES {
        return Err(too_big());
    }
    let mut total = 0u64;
    for i in 0..archive.len() {
        if cancel.load(Ordering::Relaxed) {
            return Err(cancelled());
        }
        let mut entry = match archive.by_index(i) {
            Ok(entry) => entry,
            Err(zip::result::ZipError::UnsupportedArchive(why)) if why.to_ascii_lowercase().contains("password") => {
                return Err(password_protected());
            }
            Err(e) => return Err(unreadable(source, e)),
        };
        let Some(rel) = entry.enclosed_name() else { continue };
        let target = dest.join(rel);
        if entry.is_dir() {
            fs::create_dir_all(&target).map_err(|e| Error::io("create", &target, e))?;
            continue;
        }
        total += entry.size();
        if total > MAX_UNPACKED {
            return Err(too_big());
        }
        write_entry(&target, &mut entry)?;
    }
    Ok(())
}

fn un7z(source: &Path, dest: &Path, cancel: &AtomicBool) -> Result<()> {
    use sevenz_rust2::{ArchiveReader, Error as SevenError, Password};
    let file = File::open(source).map_err(|e| Error::io("open", source, e))?;
    let mut archive = ArchiveReader::new(file, Password::empty()).map_err(|e| match e {
        SevenError::PasswordRequired | SevenError::MaybeBadPassword(_) => password_protected(),
        e => unreadable(source, e),
    })?;
    let mut total = 0u64;
    let mut count = 0usize;
    let mut problem: Option<Error> = None;
    let outcome = archive.for_each_entries(|entry, reader| {
        if cancel.load(Ordering::Relaxed) {
            problem = Some(cancelled());
            return Ok(false);
        }
        count += 1;
        if count > MAX_ENTRIES {
            problem = Some(too_big());
            return Ok(false);
        }
        let Some(rel) = safe_relative(entry.name()) else {
            io::copy(reader, &mut io::sink())?;
            return Ok(true);
        };
        let target = dest.join(rel);
        if entry.is_directory() {
            fs::create_dir_all(&target)?;
            return Ok(true);
        }
        total += entry.size();
        if total > MAX_UNPACKED {
            problem = Some(too_big());
            return Ok(false);
        }
        if let Err(e) = write_entry(&target, reader) {
            problem = Some(e);
            return Ok(false);
        }
        Ok(true)
    });
    if let Some(problem) = problem {
        return Err(problem);
    }
    outcome.map_err(|e| match e {
        SevenError::PasswordRequired | SevenError::MaybeBadPassword(_) => password_protected(),
        e => unreadable(source, e),
    })
}

fn write_entry(target: &Path, reader: &mut dyn Read) -> Result<()> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| Error::io("create", parent, e))?;
    }
    let mut out = File::create(target).map_err(|e| Error::io("write", target, e))?;
    io::copy(reader, &mut out)
        .and_then(|_| out.flush())
        .map_err(|e| Error::io("write", target, e))?;
    Ok(())
}

fn safe_relative(name: &str) -> Option<PathBuf> {
    let path = PathBuf::from(name.replace('\\', "/"));
    let ok = !name.is_empty()
        && path
            .components()
            .all(|c| matches!(c, Component::Normal(_) | Component::CurDir));
    ok.then_some(path)
}

pub fn place(unpacked: &Path, game: &GameLayout, name: &str) -> Result<Placement> {
    let root_names = entry_names(game.root);
    let exe_dir = game.exe_dir();
    let exe_names = entry_names(&game.root.join(&exe_dir));

    let mut from = unpacked.to_path_buf();
    for _ in 0..4 {
        let entries = meaningful_entries(&from);
        let [only] = entries.as_slice() else { break };
        let lower = only.to_ascii_lowercase();
        let is_dir = from.join(only).is_dir();
        if !is_dir || root_names.contains(&lower) || exe_names.contains(&lower) || STRUCTURAL.contains(&lower.as_str())
        {
            break;
        }
        from = from.join(only);
    }

    let top: Vec<String> = meaningful_entries(&from);
    if top.is_empty() {
        return Err(Error::invalid("This mod has no files to install."));
    }
    let lower: HashSet<String> = top.iter().map(|n| n.to_ascii_lowercase()).collect();
    if lower.contains("fomod") {
        return Err(Error::invalid(
            "This mod has its own installer with choices, which Starex does not support yet. Pick the files for your setup and add that folder instead.",
        ));
    }
    let files = files_under(&from);
    let ext_of = |p: &String| {
        Path::new(p)
            .extension()
            .map(|e| e.to_string_lossy().to_ascii_lowercase())
            .unwrap_or_default()
    };
    let exts: HashSet<String> = files.iter().map(ext_of).collect();
    let only = |allowed: &[&str]| exts.iter().all(|e| allowed.contains(&e.as_str()));
    let placed = |kind, target: String| {
        Ok(Placement {
            kind,
            target,
            from: from.clone(),
        })
    };
    let join = |a: &str, b: &str| match (a.is_empty(), b.is_empty()) {
        (true, _) => b.to_owned(),
        (_, true) => a.to_owned(),
        _ => format!("{a}/{b}"),
    };

    if lower.contains("bepinex") {
        let loader = from.join(top_name(&top, "bepinex")).join("core").is_dir()
            || lower.contains("winhttp.dll")
            || lower.contains("doorstop_config.ini");
        return placed(if loader { ModKind::Loader } else { ModKind::Bepinex }, String::new());
    }
    if lower.iter().any(|n| PROXY_DLLS.contains(&n.as_str()))
        || lower.contains("melonloader")
        || lower.contains("doorstop_config.ini")
        || lower.contains("reshade-shaders")
        || lower.contains("reshade.ini")
    {
        return placed(ModKind::Loader, exe_dir);
    }
    let kind_by_files = if exts.contains("pak") {
        ModKind::Pak
    } else if exts.contains("asi") {
        ModKind::Asi
    } else {
        ModKind::Files
    };
    if lower.iter().any(|n| root_names.contains(n)) {
        return placed(kind_by_files, String::new());
    }
    if !exe_dir.is_empty() && lower.iter().any(|n| exe_names.contains(n)) {
        return placed(kind_by_files, exe_dir);
    }
    if only(&["pak", "utoc", "ucas", "sig"]) {
        let Some(paks) = game.paks_dir() else {
            return Err(Error::invalid(
                "This is an Unreal Engine .pak mod, but this game has no Paks folder for it.",
            ));
        };
        let target = if lower.contains("~mods") {
            paks
        } else {
            join(&paks, "~mods")
        };
        return placed(ModKind::Pak, target);
    }
    if exts.contains("asi") && only(&["asi", "ini", "cfg", "json", "txt", "toml"]) {
        let folder = ["scripts", "plugins"]
            .into_iter()
            .find(|f| exe_names.contains(*f))
            .map(|f| join(&exe_dir, f))
            .unwrap_or_else(|| exe_dir.clone());
        return placed(ModKind::Asi, folder);
    }
    if exts.contains("dll") && only(&["dll", "pdb", "xml", "json", "cfg", "txt", "mdb"]) && game.is_unity() {
        return placed(ModKind::Bepinex, format!("BepInEx/plugins/{}", folder_safe(name)));
    }
    Err(Error::invalid(
        "Starex could not tell where this mod's files go. Add the folder whose layout matches the game's own folder.",
    ))
}

const STRUCTURAL: &[&str] = &[
    "bepinex",
    "melonloader",
    "plugins",
    "scripts",
    "mods",
    "~mods",
    "data",
    "content",
    "binaries",
    "paks",
    "reshade-shaders",
    "fomod",
];

const PROXY_DLLS: &[&str] = &[
    "dinput8.dll",
    "version.dll",
    "winmm.dll",
    "winhttp.dll",
    "dsound.dll",
    "d3d8.dll",
    "d3d9.dll",
    "d3d11.dll",
    "dxgi.dll",
    "xinput1_3.dll",
    "xinput1_4.dll",
];

fn top_name<'a>(names: &'a [String], lower: &'a str) -> &'a str {
    names
        .iter()
        .find(|n| n.eq_ignore_ascii_case(lower))
        .map(String::as_str)
        .unwrap_or(lower)
}

fn entry_names(dir: &Path) -> HashSet<String> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().to_ascii_lowercase())
        .collect()
}

fn meaningful_entries(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| !is_extra(&e.path()))
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

fn is_extra(path: &Path) -> bool {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if name == "__macosx" || name == ".ds_store" || name == "thumbs.db" {
        return true;
    }
    if path.is_dir() {
        return false;
    }
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if ext == "url" {
        return true;
    }
    let doc = ["readme", "read me", "license", "licence", "changelog", "credits"]
        .iter()
        .any(|p| name.starts_with(p));
    doc && matches!(ext.as_str(), "" | "txt" | "md" | "rtf" | "pdf" | "html" | "htm")
}

fn files_under(dir: &Path) -> Vec<String> {
    let mut files: Vec<String> = WalkDir::new(dir)
        .min_depth(1)
        .into_iter()
        .filter_entry(|e| !is_extra(e.path()))
        .flatten()
        .filter(|e| e.file_type().is_file())
        .filter_map(|e| e.path().strip_prefix(dir).ok().map(slashes))
        .collect();
    files.sort();
    files
}

pub fn stage(mods_dir: &Path, placement: &Placement, name: &str) -> Result<Mod> {
    let id = uuid::Uuid::new_v4().simple().to_string()[..12].to_owned();
    let files_root = mods_dir.join(&id).join(FILES);
    let target_dir = files_root.join(&placement.target);
    fs::create_dir_all(&target_dir).map_err(|e| Error::io("create", &target_dir, e))?;

    let mut list = Vec::new();
    let mut bytes = 0;
    for rel in files_under(&placement.from) {
        let from = placement.from.join(&rel);
        let to = target_dir.join(&rel);
        if let Some(parent) = to.parent() {
            fs::create_dir_all(parent).map_err(|e| Error::io("create", parent, e))?;
        }
        if fs::rename(&from, &to).is_err() {
            fs::copy(&from, &to).map_err(|e| Error::io("copy", &from, e))?;
        }
        bytes += fs::metadata(&to).map(|m| m.len()).unwrap_or(0);
        list.push(if placement.target.is_empty() {
            rel
        } else {
            format!("{}/{rel}", placement.target)
        });
    }
    if list.is_empty() {
        let _ = fs::remove_dir_all(mods_dir.join(&id));
        return Err(Error::invalid("This mod has no files to install."));
    }
    write_json_atomic(&mods_dir.join(&id).join(FILE_LIST), &list)?;
    Ok(Mod {
        id,
        name: name.to_owned(),
        kind: placement.kind,
        enabled: false,
        added_at: now_secs(),
        target: placement.target.clone(),
        files: list.len() as u64,
        bytes,
        scan: None,
        game_stamp: None,
        last_launch: None,
    })
}

pub fn staged_files(mods_dir: &Path, mod_id: &str) -> PathBuf {
    mods_dir.join(mod_id).join(FILES)
}

pub fn discard(mods_dir: &Path, mod_id: &str) {
    if valid_id(mod_id) {
        let _ = fs::remove_dir_all(mods_dir.join(mod_id));
    }
}

pub fn add(mods_dir: &Path, new: Mod) -> Result<()> {
    let mut list = load_list(mods_dir)?;
    list.mods.push(new);
    save_list(mods_dir, &list)
}

pub fn display_name(source: &Path) -> String {
    let stem = if source.is_dir() {
        source.file_name()
    } else {
        source.file_stem()
    }
    .map(|s| s.to_string_lossy().into_owned())
    .unwrap_or_default();
    let mut parts = Vec::new();
    for part in stem.split('-') {
        if !parts.is_empty() && part.len() >= 3 && part.chars().all(|c| c.is_ascii_digit()) {
            break;
        }
        parts.push(part);
    }
    let name = parts.join("-").replace('_', " ");
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() { "Mod".to_owned() } else { name }
}

pub fn list(mods_dir: &Path) -> Result<Vec<Mod>> {
    Ok(load_list(mods_dir)?.mods)
}

pub fn overview(mods_dir: &Path, game: &GameLayout) -> Result<Vec<ModEntry>> {
    let list = load_list(mods_dir)?;
    let checks = Checks::new(game, mods_dir);
    let deployment = load_deployment(mods_dir)?;
    let names: HashMap<&str, &str> = list.mods.iter().map(|m| (m.id.as_str(), m.name.as_str())).collect();

    let mut providers: BTreeMap<String, Vec<&str>> = BTreeMap::new();
    for m in list.mods.iter().filter(|m| m.enabled) {
        for rel in mod_files(mods_dir, &m.id) {
            providers.entry(rel.to_ascii_lowercase()).or_default().push(&m.id);
        }
    }
    let mut wins: HashMap<(&str, &str), u64> = HashMap::new();
    for ids in providers.values().filter(|ids| ids.len() > 1) {
        let winner = ids[ids.len() - 1];
        for loser in &ids[..ids.len() - 1] {
            if *loser != winner {
                *wins.entry((winner, *loser)).or_default() += 1;
            }
        }
    }
    let overlaps = |id: &str, beats: bool| -> Vec<Overlap> {
        let mut out: Vec<Overlap> = wins
            .iter()
            .filter_map(|(&(winner, loser), n)| {
                let other = match beats {
                    true if winner == id => loser,
                    false if loser == id => winner,
                    _ => return None,
                };
                Some(Overlap {
                    mod_id: other.to_owned(),
                    name: names.get(other).copied().unwrap_or("another mod").to_owned(),
                    files: *n,
                })
            })
            .collect();
        out.sort_by(|a, b| b.files.cmp(&a.files).then(a.name.cmp(&b.name)));
        out
    };

    Ok(list
        .mods
        .iter()
        .map(|m| {
            let id = m.id.as_str();
            ModEntry {
                overrides: overlaps(id, true),
                overridden_by: overlaps(id, false),
                replaces: deployment
                    .files
                    .values()
                    .filter(|d| d.mod_id == m.id && d.backed_up)
                    .count() as u64,
                warnings: checks.warnings(m, &list.mods),
                info: m.clone(),
            }
        })
        .collect())
}

pub const CRASH_WINDOW_SECS: u64 = 30;

pub fn looks_like_crash(
    seconds: u64,
    exit_code: Option<i32>,
    known_crash: bool,
    crash_report: bool,
    stopped: bool,
) -> bool {
    if stopped {
        return false;
    }
    known_crash || crash_report || (seconds < CRASH_WINDOW_SECS && exit_code.is_some_and(|c| c != 0))
}

pub fn crash_report_since(game: &GameLayout, since: u64) -> bool {
    let fresh = |path: &Path| fs::metadata(path).map(|m| modified_secs(&m) >= since).unwrap_or(false);
    let exe_dir = game.executable.parent().unwrap_or(game.root);
    let dump = fs::read_dir(exe_dir)
        .into_iter()
        .flatten()
        .flatten()
        .any(|e| e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("dmp")) && fresh(&e.path()));
    dump || WalkDir::new(game.root)
        .min_depth(2)
        .max_depth(4)
        .into_iter()
        .flatten()
        .filter(|e| e.file_type().is_dir() && e.file_name().eq_ignore_ascii_case("Crashes"))
        .filter(|e| {
            e.path()
                .parent()
                .and_then(|p| p.file_name())
                .is_some_and(|n| n.eq_ignore_ascii_case("Saved"))
        })
        .any(|e| {
            fs::read_dir(e.path())
                .into_iter()
                .flatten()
                .flatten()
                .any(|c| fresh(&c.path()))
        })
}

pub fn record_launch(mods_dir: &Path, game: &GameLayout, started_at: u64, end: SessionEnd) -> Result<Vec<Suspect>> {
    let mut list = load_list(mods_dir)?;
    if list.mods.is_empty() {
        return Ok(Vec::new());
    }
    let at = now_secs();
    let failed = load_failures(mods_dir, game, started_at, &list.mods);
    let mut suspects = Vec::new();
    let untested = list.untested.clone();
    for m in list.mods.iter_mut().filter(|m| m.enabled) {
        if let Some(detail) = failed.get(&m.id) {
            m.last_launch = Some(LaunchResult {
                at,
                outcome: LaunchOutcome::FailedToLoad,
                detail: Some(detail.clone()),
            });
            continue;
        }
        match end {
            SessionEnd::Worked => {
                m.last_launch = Some(LaunchResult {
                    at,
                    outcome: LaunchOutcome::Worked,
                    detail: None,
                });
            }
            SessionEnd::Crashed if untested.contains(&m.id) => {
                m.last_launch = Some(LaunchResult {
                    at,
                    outcome: LaunchOutcome::Crashed,
                    detail: None,
                });
                suspects.push(Suspect {
                    id: m.id.clone(),
                    name: m.name.clone(),
                });
            }
            SessionEnd::Crashed => {}
        }
    }
    if end == SessionEnd::Worked {
        list.untested.clear();
    }
    save_list(mods_dir, &list)?;
    Ok(suspects)
}

fn load_failures(mods_dir: &Path, game: &GameLayout, since: u64, mods: &[Mod]) -> HashMap<String, String> {
    let exe_dir = game.executable.parent().unwrap_or(game.root);
    let logs = [
        exe_dir.join("BepInEx").join("LogOutput.log"),
        exe_dir.join("BepInEx").join("LogOutput.txt"),
        exe_dir.join("MelonLoader").join("Latest.log"),
        exe_dir.join("MelonLoader").join("Logs").join("Latest.log"),
    ];
    let mut problems: Vec<String> = Vec::new();
    for log in logs {
        let fresh = fs::metadata(&log).is_ok_and(|m| modified_secs(&m) >= since);
        if !fresh {
            continue;
        }
        let Ok(bytes) = fs::read(&log) else { continue };
        problems.extend(
            String::from_utf8_lossy(&bytes)
                .lines()
                .filter(|l| is_error_line(l))
                .map(str::to_owned),
        );
    }
    let mut out = HashMap::new();
    if problems.is_empty() {
        return out;
    }
    for m in mods.iter().filter(|m| m.enabled && m.kind != ModKind::Loader) {
        let mut keys: Vec<String> = mod_files(mods_dir, &m.id)
            .iter()
            .filter(|f| f.to_ascii_lowercase().ends_with(".dll"))
            .filter_map(|f| {
                Path::new(f)
                    .file_stem()
                    .map(|s| s.to_string_lossy().to_ascii_lowercase())
            })
            .collect();
        keys.push(m.name.to_ascii_lowercase());
        keys.retain(|k| k.len() >= 3);
        if let Some(line) = problems.iter().find(|l| {
            let lower = l.to_ascii_lowercase();
            keys.iter().any(|k| lower.contains(k.as_str()))
        }) {
            out.insert(m.id.clone(), line.trim().chars().take(160).collect());
        }
    }
    out
}

fn is_error_line(line: &str) -> bool {
    let start = line
        .trim_start()
        .chars()
        .take(48)
        .collect::<String>()
        .to_ascii_lowercase();
    start.contains("[error") || start.contains("[fatal") || start.contains("] [error]")
}

pub fn stamp(executable: &Path) -> Option<GameStamp> {
    let meta = fs::metadata(executable).ok()?;
    let mut hasher = blake3::Hasher::new();
    hasher.update_mmap(executable).ok()?;
    Some(GameStamp {
        size: meta.len(),
        modified: modified_secs(&meta),
        blake3: hasher.finalize().to_hex().to_string(),
    })
}

fn modified_secs(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or_default()
}

pub fn confirm(mods_dir: &Path, mod_id: &str, executable: &Path) -> Result<()> {
    let mut list = load_list(mods_dir)?;
    let m = list
        .mods
        .iter_mut()
        .find(|m| m.id == mod_id)
        .ok_or_else(|| Error::invalid("That mod is no longer in the list."))?;
    m.game_stamp = stamp(executable);
    save_list(mods_dir, &list)
}

pub fn anti_cheat(game: &GameLayout) -> Option<&'static str> {
    if is_riot_game(game) {
        return Some("Riot Vanguard");
    }
    let known: &[(&str, &str)] = &[
        ("easyanticheat", "Easy Anti-Cheat"),
        ("easyanticheat_eos", "Easy Anti-Cheat"),
        ("start_protected_game.exe", "Easy Anti-Cheat"),
        ("eaanticheat", "EA Anti-Cheat"),
        ("eaanticheat.gameservicelauncher.exe", "EA Anti-Cheat"),
        ("battleye", "BattlEye"),
        ("gameguard", "nProtect GameGuard"),
        ("gamemon.des", "nProtect GameGuard"),
        ("gameguard.des", "nProtect GameGuard"),
        ("xigncode", "XIGNCODE3"),
        ("x3.xem", "XIGNCODE3"),
        ("xxd-0.xem", "XIGNCODE3"),
        ("pnkbstra.exe", "PunkBuster"),
        ("pnkbstrb.exe", "PunkBuster"),
        ("pbsvc.exe", "PunkBuster"),
        ("mhyprot.sys", "HoYoverse anti-cheat (mhyprot)"),
        ("mhyprot2.sys", "HoYoverse anti-cheat (mhyprot)"),
        ("mhyprot3.sys", "HoYoverse anti-cheat (mhyprot)"),
        ("mhypbase.dll", "HoYoverse anti-cheat (mhyprot)"),
    ];
    let denuvo = [
        "denuvo-anti-cheat",
        "denuvo anti-cheat",
        "denuvo_anti_cheat",
        "denuvoanticheat",
    ];
    WalkDir::new(game.root)
        .min_depth(1)
        .max_depth(3)
        .into_iter()
        .flatten()
        .find_map(|e| {
            let name = e.file_name().to_string_lossy().to_ascii_lowercase();
            if denuvo.iter().any(|d| name.contains(d)) {
                return Some("Denuvo Anti-Cheat");
            }
            known.iter().find(|(n, _)| *n == name).map(|(_, label)| *label)
        })
}

fn is_riot_game(game: &GameLayout) -> bool {
    let in_riot_folder = [game.root, game.executable].iter().any(|p| {
        p.components()
            .any(|c| c.as_os_str().to_string_lossy().eq_ignore_ascii_case("Riot Games"))
    });
    let riot_program = game
        .executable
        .file_name()
        .map(|n| n.to_string_lossy().to_ascii_lowercase())
        .is_some_and(|n| {
            [
                "valorant.exe",
                "valorant-win64-shipping.exe",
                "leagueclient.exe",
                "league of legends.exe",
            ]
            .contains(&n.as_str())
        });
    in_riot_folder || riot_program
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Runtime {
    Mono,
    Il2cpp,
}

impl Runtime {
    fn label(self) -> &'static str {
        match self {
            Self::Mono => "Mono",
            Self::Il2cpp => "IL2CPP",
        }
    }

    fn of_bepinex<'a>(core_files: impl IntoIterator<Item = &'a str>) -> Option<Self> {
        let mut found = None;
        for name in core_files {
            match name.rsplit('/').next().unwrap_or(name) {
                "bepinex.unity.il2cpp.dll" => return Some(Self::Il2cpp),
                "bepinex.unity.mono.dll" | "bepinex.dll" => found = Some(Self::Mono),
                _ => {}
            }
        }
        found
    }
}

struct Checks<'a> {
    game: &'a GameLayout<'a>,
    mods_dir: &'a Path,
    exe_dir: PathBuf,
    arch: Option<Arch>,
    runtime: Option<Runtime>,
    bepinex: Option<(Option<Runtime>, Option<Arch>)>,
    asi_loader: Option<Option<Arch>>,
    now: std::cell::OnceCell<Option<GameStamp>>,
}

const ASI_LOADER_NAMES: &[&str] = &[
    "dinput8.dll",
    "version.dll",
    "winmm.dll",
    "winhttp.dll",
    "dsound.dll",
    "d3d8.dll",
    "d3d9.dll",
    "d3d11.dll",
    "dxgi.dll",
    "xinput1_3.dll",
    "xinput1_4.dll",
    "vorbisfile.dll",
    "binkw32.dll",
];

impl<'a> Checks<'a> {
    fn new(game: &'a GameLayout<'a>, mods_dir: &'a Path) -> Self {
        let exe_dir = game.executable.parent().unwrap_or(game.root).to_path_buf();
        let arch = binary_arch(game.executable);
        let runtime = if exe_dir.join("GameAssembly.dll").is_file() {
            Some(Runtime::Il2cpp)
        } else if fs::read_dir(&exe_dir).into_iter().flatten().flatten().any(|e| {
            e.file_name().to_string_lossy().to_ascii_lowercase().ends_with("_data") && e.path().join("Managed").is_dir()
        }) {
            Some(Runtime::Mono)
        } else {
            None
        };
        let core = exe_dir.join("BepInEx").join("core");
        let bepinex = core.is_dir().then(|| {
            let names: Vec<String> = fs::read_dir(&core)
                .into_iter()
                .flatten()
                .flatten()
                .map(|e| e.file_name().to_string_lossy().to_ascii_lowercase())
                .collect();
            let starter = ["winhttp.dll", "version.dll"]
                .iter()
                .map(|n| exe_dir.join(n))
                .find(|p| p.is_file());
            (
                Runtime::of_bepinex(names.iter().map(String::as_str)),
                starter.and_then(|p| binary_arch(&p)),
            )
        });
        let asi_loader = ASI_LOADER_NAMES
            .iter()
            .map(|n| exe_dir.join(n))
            .find(|p| loads_asi(p))
            .map(|p| binary_arch(&p));
        Self {
            game,
            mods_dir,
            exe_dir,
            arch,
            runtime,
            bepinex,
            asi_loader,
            now: std::cell::OnceCell::new(),
        }
    }

    fn warnings(&self, m: &Mod, all: &[Mod]) -> Vec<ModWarning> {
        let mut out = Vec::new();
        let mut warn = |kind, message: String| out.push(ModWarning { kind, message });
        let files = mod_files(self.mods_dir, &m.id);
        let lower: Vec<String> = files.iter().map(|f| f.to_ascii_lowercase()).collect();

        match m.kind {
            ModKind::Bepinex => match self.bepinex {
                None => match bepinex_mod(self.mods_dir, all) {
                    Some(loader) if !loader.enabled => warn(
                        WarningKind::MissingLoader,
                        format!("Needs BepInEx. Turn on {} to use it.", loader.name),
                    ),
                    _ => warn(
                        WarningKind::MissingLoader,
                        "Needs BepInEx, which is not in this game. Add BepInEx as a mod first.".into(),
                    ),
                },
                Some((installed, starter)) => {
                    if let (Some(game), Some(have)) = (self.runtime, installed)
                        && game != have
                    {
                        warn(
                            WarningKind::WrongBuild,
                            format!(
                                "This is a {} game, but the BepInEx in it is for {} games.",
                                game.label(),
                                have.label()
                            ),
                        );
                    } else if let Some(problem) = self.arch_mismatch(starter, "BepInEx") {
                        warn(WarningKind::WrongBuild, problem);
                    }
                }
            },
            ModKind::Asi => match self.asi_loader {
                None => match asi_loader_mod(self.mods_dir, all) {
                    Some(loader) if !loader.enabled => warn(
                        WarningKind::MissingLoader,
                        format!("Needs an ASI loader. Turn on {} to use it.", loader.name),
                    ),
                    _ => warn(
                        WarningKind::MissingLoader,
                        "Needs an ASI loader, which is not in this game. Add one as a mod first.".into(),
                    ),
                },
                Some(loader_arch) => {
                    let script = files.iter().find(|f| f.to_ascii_lowercase().ends_with(".asi"));
                    let script_arch = script.and_then(|f| binary_arch(&staged_files(self.mods_dir, &m.id).join(f)));
                    if let Some(problem) = self
                        .arch_mismatch(script_arch, "This script")
                        .or_else(|| self.arch_mismatch(loader_arch, "The ASI loader"))
                    {
                        warn(WarningKind::WrongBuild, problem);
                    }
                }
            },
            ModKind::Loader => {
                let runtime = Runtime::of_bepinex(
                    lower
                        .iter()
                        .filter(|f| f.starts_with("bepinex/core/"))
                        .map(String::as_str),
                );
                if let (Some(game), Some(have)) = (self.runtime, runtime)
                    && game != have
                {
                    warn(
                        WarningKind::WrongBuild,
                        format!(
                            "This BepInEx is for {} games, but this is a {} game.",
                            have.label(),
                            game.label()
                        ),
                    );
                } else {
                    let exe_rel = slashes(self.exe_dir.strip_prefix(self.game.root).unwrap_or(Path::new("")));
                    let beside: Vec<&String> = files
                        .iter()
                        .filter(|f| {
                            let parent = f.rsplit_once('/').map(|(p, _)| p).unwrap_or("");
                            parent.eq_ignore_ascii_case(&exe_rel) && f.to_ascii_lowercase().ends_with(".dll")
                        })
                        .collect();
                    let staged = staged_files(self.mods_dir, &m.id);
                    if let Some(problem) = beside
                        .iter()
                        .find_map(|f| self.arch_mismatch(binary_arch(&staged.join(f)), "This loader"))
                    {
                        warn(WarningKind::WrongBuild, problem);
                    }
                }
            }
            ModKind::Pak | ModKind::Files => {}
        }

        if let Some(then) = &m.game_stamp
            && self.game_changed(then)
        {
            warn(
                WarningKind::GameUpdated,
                "The game changed since this mod was added. It may need an update.".into(),
            );
        }
        out
    }

    fn arch_mismatch(&self, theirs: Option<Arch>, what: &str) -> Option<String> {
        let (game, theirs) = (self.arch?, theirs?);
        let comparable = |a: Arch| matches!(a, Arch::X86 | Arch::X64 | Arch::Arm64);
        (comparable(game) && comparable(theirs) && game != theirs)
            .then(|| format!("{what} is {}, but the game is {}.", theirs.label(), game.label()))
    }

    fn game_changed(&self, then: &GameStamp) -> bool {
        let Ok(meta) = fs::metadata(self.game.executable) else {
            return false;
        };
        if meta.len() == then.size && modified_secs(&meta) == then.modified {
            return false;
        }
        self.now
            .get_or_init(|| stamp(self.game.executable))
            .as_ref()
            .is_some_and(|now| now.blake3 != then.blake3)
    }
}

fn binary_arch(path: &Path) -> Option<Arch> {
    crate::binary::probe(path).ok().map(|b| b.arch)
}

fn loads_asi(path: &Path) -> bool {
    let Ok(bytes) = fs::read(path) else { return false };
    let wide: Vec<u8> = ".asi".encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
    contains(&bytes, b".asi") || contains(&bytes, &wide)
}

fn contains(haystack: &[u8], needle: &[u8]) -> bool {
    haystack.windows(needle.len()).any(|w| w == needle)
}

fn bepinex_mod<'m>(mods_dir: &Path, all: &'m [Mod]) -> Option<&'m Mod> {
    all.iter().find(|m| {
        m.kind == ModKind::Loader
            && mod_files(mods_dir, &m.id)
                .iter()
                .any(|f| f.to_ascii_lowercase().contains("bepinex/core/"))
    })
}

fn asi_loader_mod<'m>(mods_dir: &Path, all: &'m [Mod]) -> Option<&'m Mod> {
    all.iter().find(|m| {
        m.kind == ModKind::Loader && {
            let staged = staged_files(mods_dir, &m.id);
            mod_files(mods_dir, &m.id).iter().any(|f| {
                let name = f.rsplit('/').next().unwrap_or(f).to_ascii_lowercase();
                ASI_LOADER_NAMES.contains(&name.as_str()) && loads_asi(&staged.join(f))
            })
        }
    })
}

pub fn set_enabled(mods_dir: &Path, game_root: &Path, mod_id: &str, enabled: bool) -> Result<()> {
    change(mods_dir, game_root, |list| {
        let m = list
            .mods
            .iter_mut()
            .find(|m| m.id == mod_id)
            .ok_or_else(|| Error::invalid("That mod is no longer in the list."))?;
        m.enabled = enabled;
        list.untested.retain(|id| id != mod_id);
        if enabled {
            m.last_launch = None;
            list.untested.push(mod_id.to_owned());
        }
        Ok(())
    })
}

pub fn reorder(mods_dir: &Path, game_root: &Path, mod_id: &str, step: i32) -> Result<()> {
    change(mods_dir, game_root, |list| {
        let from = list
            .mods
            .iter()
            .position(|m| m.id == mod_id)
            .ok_or_else(|| Error::invalid("That mod is no longer in the list."))?;
        let to = from as i64 + step as i64;
        if (0..list.mods.len() as i64).contains(&to) {
            list.mods.swap(from, to as usize);
        }
        Ok(())
    })
}

pub fn remove(mods_dir: &Path, game_root: &Path, mod_id: &str) -> Result<()> {
    change(mods_dir, game_root, |list| {
        list.mods.retain(|m| m.id != mod_id);
        list.untested.retain(|id| id != mod_id);
        Ok(())
    })?;
    discard(mods_dir, mod_id);
    Ok(())
}

pub fn disable_all(mods_dir: &Path, game_root: &Path) -> Result<()> {
    if load_list(mods_dir)?.mods.iter().all(|m| !m.enabled) {
        return Ok(());
    }
    change(mods_dir, game_root, |list| {
        for m in &mut list.mods {
            m.enabled = false;
        }
        list.untested.clear();
        Ok(())
    })
}

pub fn remove_all(mods_dir: &Path, game_root: &Path) -> Result<()> {
    if !mods_dir.exists() {
        return Ok(());
    }
    change(mods_dir, game_root, |list| {
        list.mods.clear();
        Ok(())
    })?;
    fs::remove_dir_all(mods_dir).map_err(|e| Error::io("delete", mods_dir, e))
}

pub fn deployed_paths(mods_dir: &Path) -> HashSet<String> {
    load_deployment(mods_dir)
        .map(|d| d.files.into_keys().collect())
        .unwrap_or_default()
}

fn change(mods_dir: &Path, game_root: &Path, edit: impl FnOnce(&mut ModList) -> Result<()>) -> Result<()> {
    let before = load_list(mods_dir)?;
    let mut after = load_list(mods_dir)?;
    edit(&mut after)?;
    if let Err(e) = deploy(mods_dir, game_root, &after) {
        if let Err(again) = deploy(mods_dir, game_root, &before) {
            log::warn!("could not undo a failed mod change: {again}");
        }
        return Err(e);
    }
    save_list(mods_dir, &after)
}

fn deploy(mods_dir: &Path, root: &Path, list: &ModList) -> Result<()> {
    let mut state = load_deployment(mods_dir)?;
    let result = sync(mods_dir, root, list, &mut state);
    let saved = write_json_atomic(&mods_dir.join(DEPLOYMENT), &state);
    result.and(saved)
}

fn sync(mods_dir: &Path, root: &Path, list: &ModList, state: &mut Deployment) -> Result<()> {
    if !root.is_dir() {
        return Err(Error::invalid("The game folder is missing, so mods cannot be changed."));
    }
    let originals = mods_dir.join(ORIGINALS);

    let mut wanted: BTreeMap<String, (String, String)> = BTreeMap::new();
    for m in list.mods.iter().filter(|m| m.enabled) {
        for rel in mod_files(mods_dir, &m.id) {
            wanted.insert(rel.to_ascii_lowercase(), (rel, m.id.clone()));
        }
    }

    let stale: Vec<String> = state
        .files
        .iter()
        .filter(|(key, d)| wanted.get(*key).is_none_or(|(_, id)| *id != d.mod_id))
        .map(|(key, _)| key.clone())
        .collect();
    for key in stale {
        let deployed = state.files[&key].clone();
        let path = inside(root, &deployed.path)?;
        remove_file(&path)?;
        if wanted.contains_key(&key) {
            state.files.get_mut(&key).expect("present").mod_id.clear();
            continue;
        }
        if deployed.backed_up {
            let kept = inside(&originals, &deployed.path)?;
            move_file(&kept, &path)?;
        }
        state.files.remove(&key);
    }

    for (key, (rel, mod_id)) in &wanted {
        let dest = inside(root, rel)?;
        if state.files.get(key).is_some_and(|d| d.mod_id == *mod_id) && dest.is_file() {
            continue;
        }
        let mut backed_up = state.files.get(key).is_some_and(|d| d.backed_up);
        if !state.files.contains_key(key) && dest.exists() {
            let kept = inside(&originals, rel)?;
            if kept.exists() {
                remove_file(&dest)?;
            } else {
                move_file(&dest, &kept)?;
            }
            backed_up = true;
        }
        create_parents(root, rel, &mut state.dirs)?;
        let source = inside(&mods_dir.join(mod_id).join(FILES), rel)?;
        link_or_copy(&source, &dest)?;
        state.files.insert(
            key.clone(),
            Deployed {
                path: rel.clone(),
                mod_id: mod_id.clone(),
                backed_up,
            },
        );
    }

    let mut dirs: Vec<String> = state.dirs.iter().cloned().collect();
    dirs.sort_by_key(|d| std::cmp::Reverse(d.matches('/').count()));
    for dir in dirs {
        let path = inside(root, &dir)?;
        let empty = fs::read_dir(&path).map(|mut e| e.next().is_none()).unwrap_or(true);
        if empty {
            let _ = fs::remove_dir(&path);
            state.dirs.remove(&dir);
        }
    }
    Ok(())
}

fn create_parents(root: &Path, rel: &str, created: &mut BTreeSet<String>) -> Result<()> {
    let parts: Vec<&str> = rel.split('/').collect();
    for depth in 1..parts.len() {
        let dir = parts[..depth].join("/");
        let path = root.join(&dir);
        if !path.exists() {
            fs::create_dir(&path).map_err(|e| Error::io("create", &path, e))?;
            created.insert(dir);
        }
    }
    Ok(())
}

fn link_or_copy(source: &Path, dest: &Path) -> Result<()> {
    if fs::hard_link(source, dest).is_ok() {
        return Ok(());
    }
    fs::copy(source, dest)
        .map(|_| ())
        .map_err(|e| Error::io("copy", source, e))
}

fn move_file(from: &Path, to: &Path) -> Result<()> {
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent).map_err(|e| Error::io("create", parent, e))?;
    }
    if fs::rename(from, to).is_ok() {
        return Ok(());
    }
    fs::copy(from, to).map_err(|e| Error::io("copy", from, e))?;
    remove_file(from)
}

fn remove_file(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(Error::io("remove", path, e)),
    }
}

fn inside(root: &Path, rel: &str) -> Result<PathBuf> {
    safe_relative(rel)
        .map(|r| root.join(r))
        .ok_or_else(|| Error::invalid(format!("{rel} is not a valid mod file path.")))
}

fn mod_files(mods_dir: &Path, mod_id: &str) -> Vec<String> {
    if !valid_id(mod_id) {
        return Vec::new();
    }
    read_json::<Vec<String>>(&mods_dir.join(mod_id).join(FILE_LIST))
        .ok()
        .flatten()
        .unwrap_or_default()
}

fn load_list(mods_dir: &Path) -> Result<ModList> {
    Ok(read_json(&mods_dir.join(LIST))?.unwrap_or_default())
}

fn save_list(mods_dir: &Path, list: &ModList) -> Result<()> {
    write_json_atomic(&mods_dir.join(LIST), list)
}

fn load_deployment(mods_dir: &Path) -> Result<Deployment> {
    Ok(read_json(&mods_dir.join(DEPLOYMENT))?.unwrap_or_default())
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric())
}

fn slashes(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

fn folder_safe(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let cleaned = cleaned.trim().trim_matches('.').to_owned();
    if cleaned.is_empty() { "Mod".to_owned() } else { cleaned }
}

fn cancelled() -> Error {
    Error::invalid("Adding the mod was cancelled.")
}

fn too_big() -> Error {
    Error::invalid("This archive is too large to unpack safely.")
}

fn password_protected() -> Error {
    Error::invalid("This archive is password-protected. Extract it yourself, then add the folder.")
}

fn unreadable(source: &Path, e: impl std::fmt::Display) -> Error {
    let name = source
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    Error::invalid(format!(
        "{name} could not be opened. It may be damaged or incomplete. ({e})"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(path: &Path, bytes: &[u8]) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, bytes).unwrap();
    }

    fn unity_game(root: &Path) {
        write(&root.join("Game.exe"), b"exe");
        write(&root.join("UnityPlayer.dll"), b"unity");
        write(&root.join("Game_Data/globalgamemanagers"), b"data");
    }

    fn layout<'a>(root: &'a Path, exe: &'a Path) -> GameLayout<'a> {
        GameLayout { root, executable: exe }
    }

    fn placed(unpacked: &Path, root: &Path, exe: &Path) -> Result<Placement> {
        place(unpacked, &layout(root, exe), "Cool Mod")
    }

    #[test]
    fn places_common_mod_layouts() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("game");
        unity_game(&root);
        let exe = root.join("Game.exe");

        let a = dir.path().join("a");
        write(&a.join("Cool Mod v1/BepInEx/plugins/Cool/cool.dll"), b"x");
        write(&a.join("Cool Mod v1/README.txt"), b"read me");
        let p = placed(&a, &root, &exe).unwrap();
        assert_eq!((p.kind, p.target.as_str()), (ModKind::Bepinex, ""));
        assert_eq!(p.from, a.join("Cool Mod v1"));

        let b = dir.path().join("b");
        write(&b.join("BepInEx/core/BepInEx.dll"), b"x");
        write(&b.join("winhttp.dll"), b"x");
        assert_eq!(placed(&b, &root, &exe).unwrap().kind, ModKind::Loader);

        let c = dir.path().join("c");
        write(&c.join("cool.dll"), b"x");
        let p = placed(&c, &root, &exe).unwrap();
        assert_eq!(
            (p.kind, p.target.as_str()),
            (ModKind::Bepinex, "BepInEx/plugins/Cool Mod")
        );

        let d = dir.path().join("d");
        write(&d.join("wrapper/Game_Data/StreamingAssets/skin.bundle"), b"x");
        let p = placed(&d, &root, &exe).unwrap();
        assert_eq!((p.kind, p.target.as_str()), (ModKind::Files, ""));

        let e = dir.path().join("e");
        write(&e.join("fomod/ModuleConfig.xml"), b"x");
        write(&e.join("Option A/file.esp"), b"x");
        assert!(placed(&e, &root, &exe).is_err());
        let f = dir.path().join("f");
        write(&f.join("random/stuff.bin"), b"x");
        assert!(placed(&f, &root, &exe).is_err());
    }

    #[test]
    fn places_unreal_and_script_mods() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("game");
        let exe = root.join("Proj/Binaries/Win64/Proj-Win64-Shipping.exe");
        write(&exe, b"exe");
        write(&root.join("Proj/Content/Paks/Proj-Windows.pak"), b"pak");
        write(&root.join("Engine/Content/Paks/engine.pak"), b"pak");

        let a = dir.path().join("a");
        write(&a.join("CoolMod_P.pak"), b"x");
        let p = placed(&a, &root, &exe).unwrap();
        assert_eq!((p.kind, p.target.as_str()), (ModKind::Pak, "Proj/Content/Paks/~mods"));

        write(&root.join("Proj/Binaries/Win64/scripts/existing.asi"), b"x");
        let b = dir.path().join("b");
        write(&b.join("Cool.asi"), b"x");
        write(&b.join("Cool.ini"), b"x");
        let p = placed(&b, &root, &exe).unwrap();
        assert_eq!(
            (p.kind, p.target.as_str()),
            (ModKind::Asi, "Proj/Binaries/Win64/scripts")
        );

        let c = dir.path().join("c");
        write(&c.join("dinput8.dll"), b"x");
        let p = placed(&c, &root, &exe).unwrap();
        assert_eq!((p.kind, p.target.as_str()), (ModKind::Loader, "Proj/Binaries/Win64"));
    }

    fn add_mod(mods: &Path, root: &Path, files: &[(&str, &[u8])], name: &str) -> String {
        let unpacked = mods.parent().unwrap().join(format!("unpacked-{name}"));
        for (rel, bytes) in files {
            write(&unpacked.join(rel), bytes);
        }
        let exe = root.join("Game.exe");
        let placement = place(&unpacked, &layout(root, &exe), name).unwrap();
        let m = stage(mods, &placement, name).unwrap();
        let id = m.id.clone();
        add(mods, m).unwrap();
        id
    }

    #[test]
    fn turning_mods_off_restores_the_game_exactly() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("game");
        let mods = dir.path().join("mods");
        unity_game(&root);
        write(&root.join("Game_Data/sharedassets0.assets"), b"original");

        let a = add_mod(
            &mods,
            &root,
            &[
                ("Game_Data/sharedassets0.assets", b"from A"),
                ("Game_Data/NewFolder/extra.txt", b"A extra"),
            ],
            "A",
        );
        let b = add_mod(&mods, &root, &[("Game_Data/sharedassets0.assets", b"from B")], "B");
        assert_eq!(
            fs::read(root.join("Game_Data/sharedassets0.assets")).unwrap(),
            b"original",
            "added mods start off"
        );

        set_enabled(&mods, &root, &a, true).unwrap();
        assert_eq!(
            fs::read(root.join("Game_Data/sharedassets0.assets")).unwrap(),
            b"from A"
        );
        assert!(root.join("Game_Data/NewFolder/extra.txt").is_file());
        assert!(deployed_paths(&mods).contains("game_data/sharedassets0.assets"));

        set_enabled(&mods, &root, &b, true).unwrap();
        assert_eq!(
            fs::read(root.join("Game_Data/sharedassets0.assets")).unwrap(),
            b"from B"
        );
        let exe = root.join("Game.exe");
        let view = overview(&mods, &layout(&root, &exe)).unwrap();
        let (va, vb) = (&view[0], &view[1]);
        assert_eq!(
            vb.overrides,
            vec![Overlap {
                mod_id: a.clone(),
                name: "A".into(),
                files: 1
            }]
        );
        assert_eq!(va.overridden_by.len(), 1);
        assert_eq!(va.replaces, 0, "the game file is now B's to replace");
        assert_eq!(vb.replaces, 1);

        reorder(&mods, &root, &b, -1).unwrap();
        assert_eq!(
            fs::read(root.join("Game_Data/sharedassets0.assets")).unwrap(),
            b"from A"
        );

        set_enabled(&mods, &root, &a, false).unwrap();
        assert_eq!(
            fs::read(root.join("Game_Data/sharedassets0.assets")).unwrap(),
            b"from B"
        );
        remove(&mods, &root, &b).unwrap();
        assert_eq!(
            fs::read(root.join("Game_Data/sharedassets0.assets")).unwrap(),
            b"original"
        );
        assert!(
            !root.join("Game_Data/NewFolder").exists(),
            "folders Starex made are gone"
        );
        assert!(deployed_paths(&mods).is_empty());
        assert_eq!(list(&mods).unwrap().len(), 1);
        assert!(!mods.join(&b).exists());

        remove_all(&mods, &root).unwrap();
        assert!(!mods.exists());
        assert_eq!(
            fs::read(root.join("Game_Data/sharedassets0.assets")).unwrap(),
            b"original"
        );
    }

    #[test]
    fn unpacks_zip_archives_safely() {
        let dir = tempfile::tempdir().unwrap();
        let archive = dir.path().join("Cool_Mod-1234-1-0-99999.zip");
        {
            let mut zip = zip::ZipWriter::new(File::create(&archive).unwrap());
            let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
            zip.start_file("Cool/BepInEx/plugins/cool.dll", opts).unwrap();
            zip.write_all(b"plugin").unwrap();
            zip.start_file("../escape.dll", opts).unwrap();
            zip.write_all(b"nope").unwrap();
            zip.finish().unwrap();
        }
        let out = dir.path().join("out");
        unpack(&archive, &out, &AtomicBool::new(false)).unwrap();
        assert_eq!(fs::read(out.join("Cool/BepInEx/plugins/cool.dll")).unwrap(), b"plugin");
        assert!(!dir.path().join("escape.dll").exists());
        assert_eq!(display_name(&archive), "Cool Mod");
        assert!(unpack(&dir.path().join("x.rar"), &out, &AtomicBool::new(false)).is_err());
    }

    #[test]
    fn unpacks_7z_archives() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("src");
        write(&src.join("Cool/scripts/Cool.asi"), b"script");
        write(&src.join("Cool/scripts/Cool.ini"), b"[cool]");
        let archive = dir.path().join("Cool.7z");
        sevenz_rust2::compress_to_path(&src, &archive).unwrap();
        let out = dir.path().join("out");
        unpack(&archive, &out, &AtomicBool::new(false)).unwrap();
        assert_eq!(fs::read(out.join("Cool/scripts/Cool.asi")).unwrap(), b"script");
        assert_eq!(fs::read(out.join("Cool/scripts/Cool.ini")).unwrap(), b"[cool]");
    }

    fn kinds(view: &[ModEntry], name: &str) -> Vec<WarningKind> {
        view.iter()
            .find(|e| e.info.name == name)
            .unwrap()
            .warnings
            .iter()
            .map(|w| w.kind)
            .collect()
    }

    #[test]
    fn warns_when_bepinex_is_missing_or_the_wrong_build() {
        use crate::pe::tests::fake_pe;
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("game");
        let mods = dir.path().join("mods");
        unity_game(&root);
        fs::write(root.join("Game.exe"), fake_pe(0x8664, 2)).unwrap();
        fs::create_dir_all(root.join("Game_Data/Managed")).unwrap();
        let exe = root.join("Game.exe");
        let view = || overview(&mods, &layout(&root, &exe)).unwrap();

        let plugin = add_mod(&mods, &root, &[("BepInEx/plugins/Cool/cool.dll", b"x")], "Cool");
        set_enabled(&mods, &root, &plugin, true).unwrap();
        assert_eq!(kinds(&view(), "Cool"), [WarningKind::MissingLoader]);

        let loader = add_mod(
            &mods,
            &root,
            &[("BepInEx/core/BepInEx.dll", b"x"), ("winhttp.dll", &fake_pe(0x8664, 2))],
            "BepInEx 5",
        );
        let v = view();
        let warning = &v.iter().find(|e| e.info.name == "Cool").unwrap().warnings[0];
        assert!(warning.message.contains("Turn on BepInEx 5"), "{}", warning.message);

        set_enabled(&mods, &root, &loader, true).unwrap();
        assert!(kinds(&view(), "Cool").is_empty());
        assert!(kinds(&view(), "BepInEx 5").is_empty());

        fs::write(root.join("GameAssembly.dll"), b"il2cpp").unwrap();
        assert_eq!(kinds(&view(), "Cool"), [WarningKind::WrongBuild]);
        assert_eq!(kinds(&view(), "BepInEx 5"), [WarningKind::WrongBuild]);
    }

    #[test]
    fn warns_about_loaders_for_another_processor() {
        use crate::pe::tests::fake_pe;
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("game");
        let mods = dir.path().join("mods");
        unity_game(&root);
        fs::write(root.join("Game.exe"), fake_pe(0x8664, 2)).unwrap();
        let exe = root.join("Game.exe");

        let mut loader = fake_pe(0x014c, 2);
        loader.extend_from_slice(b"scripts\\*.asi");
        add_mod(&mods, &root, &[("dinput8.dll", &loader)], "ASI Loader x86");
        let view = overview(&mods, &layout(&root, &exe)).unwrap();
        assert_eq!(kinds(&view, "ASI Loader x86"), [WarningKind::WrongBuild]);
    }

    #[test]
    fn warns_when_asi_scripts_have_no_loader() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("game");
        let mods = dir.path().join("mods");
        unity_game(&root);
        let exe = root.join("Game.exe");
        let script = add_mod(&mods, &root, &[("Cool.asi", b"x")], "Cool Script");
        set_enabled(&mods, &root, &script, true).unwrap();
        let view = || overview(&mods, &layout(&root, &exe)).unwrap();
        assert_eq!(kinds(&view(), "Cool Script"), [WarningKind::MissingLoader]);

        fs::write(root.join("dinput8.dll"), b"MZ ... load *.asi from scripts").unwrap();
        assert!(kinds(&view(), "Cool Script").is_empty());
    }

    #[test]
    fn notices_game_updates_until_confirmed() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("game");
        let mods = dir.path().join("mods");
        unity_game(&root);
        let exe = root.join("Game.exe");
        let id = add_mod(&mods, &root, &[("Game_Data/skin.bundle", b"x")], "Skin");
        let mut list = load_list(&mods).unwrap();
        list.mods[0].game_stamp = stamp(&exe);
        save_list(&mods, &list).unwrap();
        let view = || overview(&mods, &layout(&root, &exe)).unwrap();
        assert!(kinds(&view(), "Skin").is_empty());

        fs::write(&exe, b"exe, version 2").unwrap();
        assert_eq!(kinds(&view(), "Skin"), [WarningKind::GameUpdated]);
        confirm(&mods, &id, &exe).unwrap();
        assert!(kinds(&view(), "Skin").is_empty());
    }

    fn outcome(mods: &Path, name: &str) -> Option<LaunchOutcome> {
        list(mods)
            .unwrap()
            .into_iter()
            .find(|m| m.name == name)
            .and_then(|m| m.last_launch)
            .map(|l| l.outcome)
    }

    #[test]
    fn suspects_the_mods_turned_on_since_the_last_good_launch() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("game");
        let mods = dir.path().join("mods");
        unity_game(&root);
        let exe = root.join("Game.exe");
        let game = layout(&root, &exe);

        let a = add_mod(&mods, &root, &[("Game_Data/a.bundle", b"a")], "A");
        set_enabled(&mods, &root, &a, true).unwrap();
        assert!(record_launch(&mods, &game, 0, SessionEnd::Worked).unwrap().is_empty());
        assert_eq!(outcome(&mods, "A"), Some(LaunchOutcome::Worked));

        let b = add_mod(&mods, &root, &[("Game_Data/b.bundle", b"b")], "B");
        set_enabled(&mods, &root, &b, true).unwrap();
        assert_eq!(outcome(&mods, "B"), None, "untested until the next launch");
        let suspects = record_launch(&mods, &game, 0, SessionEnd::Crashed).unwrap();
        assert_eq!(
            suspects,
            [Suspect {
                id: b.clone(),
                name: "B".into()
            }]
        );
        assert_eq!(outcome(&mods, "B"), Some(LaunchOutcome::Crashed));
        assert_eq!(outcome(&mods, "A"), Some(LaunchOutcome::Worked));

        set_enabled(&mods, &root, &b, false).unwrap();
        assert!(record_launch(&mods, &game, 0, SessionEnd::Worked).unwrap().is_empty());
        assert!(record_launch(&mods, &game, 0, SessionEnd::Crashed).unwrap().is_empty());
    }

    #[test]
    fn reads_load_failures_from_the_bepinex_log() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("game");
        let mods = dir.path().join("mods");
        unity_game(&root);
        let exe = root.join("Game.exe");
        let cool = add_mod(&mods, &root, &[("BepInEx/plugins/Cool/CoolHud.dll", b"x")], "Cool HUD");
        let fine = add_mod(&mods, &root, &[("BepInEx/plugins/Fine/Fine.dll", b"x")], "Fine");
        set_enabled(&mods, &root, &cool, true).unwrap();
        set_enabled(&mods, &root, &fine, true).unwrap();
        write(
            &root.join("BepInEx/LogOutput.log"),
            b"[Info   :   BepInEx] Loading [Fine 1.0.0]\n[Error  :   BepInEx] Could not load [CoolHud 1.2.0] because it has missing dependencies\n",
        );

        record_launch(&mods, &layout(&root, &exe), now_secs() - 5, SessionEnd::Worked).unwrap();
        assert_eq!(outcome(&mods, "Cool HUD"), Some(LaunchOutcome::FailedToLoad));
        assert_eq!(outcome(&mods, "Fine"), Some(LaunchOutcome::Worked));
        let detail = list(&mods).unwrap()[0].last_launch.clone().unwrap().detail.unwrap();
        assert!(detail.contains("missing dependencies"), "{detail}");

        record_launch(&mods, &layout(&root, &exe), now_secs() + 60, SessionEnd::Worked).unwrap();
        assert_eq!(outcome(&mods, "Cool HUD"), Some(LaunchOutcome::Worked));
    }

    #[test]
    fn tells_crashes_from_normal_exits() {
        assert!(
            looks_like_crash(4, Some(1), false, false, false),
            "closed with an error right away"
        );
        assert!(!looks_like_crash(4, Some(0), false, false, false), "quit cleanly");
        assert!(
            !looks_like_crash(600, Some(1), false, false, false),
            "an error code after a long session"
        );
        assert!(
            looks_like_crash(600, Some(-1073741819), true, false, false),
            "access violation"
        );
        assert!(
            looks_like_crash(600, Some(0), false, true, false),
            "left a crash report"
        );
        assert!(!looks_like_crash(4, Some(1), true, true, true), "stopped on purpose");

        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("game");
        unity_game(&root);
        let exe = root.join("Game.exe");
        assert!(!crash_report_since(&layout(&root, &exe), 0));
        write(&root.join("crash.dmp"), b"dump");
        assert!(crash_report_since(&layout(&root, &exe), now_secs() - 5));
        assert!(!crash_report_since(&layout(&root, &exe), now_secs() + 60));
    }

    #[test]
    fn turning_all_mods_off_keeps_the_list() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("game");
        let mods = dir.path().join("mods");
        unity_game(&root);
        write(&root.join("Game_Data/sharedassets0.assets"), b"original");
        let a = add_mod(&mods, &root, &[("Game_Data/sharedassets0.assets", b"modded")], "A");
        set_enabled(&mods, &root, &a, true).unwrap();
        assert_eq!(
            fs::read(root.join("Game_Data/sharedassets0.assets")).unwrap(),
            b"modded"
        );

        disable_all(&mods, &root).unwrap();
        assert_eq!(
            fs::read(root.join("Game_Data/sharedassets0.assets")).unwrap(),
            b"original"
        );
        assert_eq!(list(&mods).unwrap().len(), 1, "the list stays");
        assert!(list(&mods).unwrap().iter().all(|m| !m.enabled));
        let none = dir.path().join("no-mods");
        disable_all(&none, &root).unwrap();
        assert!(!none.exists());
    }

    #[test]
    fn finds_anti_cheat() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("game");
        unity_game(&root);
        let exe = root.join("Game.exe");
        assert_eq!(anti_cheat(&layout(&root, &exe)), None);
        write(&root.join("EasyAntiCheat/Settings.json"), b"{}");
        assert_eq!(anti_cheat(&layout(&root, &exe)), Some("Easy Anti-Cheat"));

        for (file, expected) in [
            ("GameGuard/GameMon.des", "nProtect GameGuard"),
            ("XIGNCODE/x3.xem", "XIGNCODE3"),
            ("pb/PnkBstrA.exe", "PunkBuster"),
            ("mhypbase.dll", "HoYoverse anti-cheat (mhyprot)"),
            (
                "Denuvo Anti-Cheat/denuvo-anti-cheat-update-service.exe",
                "Denuvo Anti-Cheat",
            ),
        ] {
            let other = dir.path().join(format!("game-{expected}"));
            unity_game(&other);
            write(&other.join(file), b"x");
            let other_exe = other.join("Game.exe");
            assert_eq!(anti_cheat(&layout(&other, &other_exe)), Some(expected), "{file}");
        }

        let valorant = dir.path().join("Riot Games/VALORANT/live");
        unity_game(&valorant);
        let valorant_exe = valorant.join("VALORANT.exe");
        write(&valorant_exe, b"exe");
        assert_eq!(anti_cheat(&layout(&valorant, &valorant_exe)), Some("Riot Vanguard"));
    }
}
