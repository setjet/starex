use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use rayon::prelude::*;
use walkdir::WalkDir;

use crate::model::Game;
use crate::{Error, Result};

pub const CANCELLED: &str = "The move was cancelled.";
const PARTIAL_SUFFIX: &str = ".starex-moving";
const BUFFER: usize = 4 * 1024 * 1024;

pub fn folder_size(dir: &Path) -> u64 {
    WalkDir::new(dir)
        .follow_links(false)
        .into_iter()
        .flatten()
        .filter(|e| e.file_type().is_file())
        .filter_map(|e| e.metadata().ok())
        .map(|m| m.len())
        .sum()
}

pub fn folder_sizes(dirs: &[PathBuf]) -> Vec<u64> {
    dirs.par_iter().map(|d| folder_size(d)).collect()
}

pub fn path_key(path: &Path) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    let trimmed = text.trim_end_matches('/');
    if cfg!(windows) {
        trimmed.to_lowercase()
    } else {
        trimmed.to_owned()
    }
}

pub fn is_inside(path: &Path, folder: &Path) -> bool {
    let (path, folder) = (path_key(path), path_key(folder));
    path == folder || path.starts_with(&format!("{folder}/"))
}

pub fn target(install_dir: &Path, parent: &Path) -> Result<PathBuf> {
    let name = install_dir
        .file_name()
        .ok_or_else(|| Error::invalid("This game's folder cannot be moved."))?;
    Ok(parent.join(name))
}

pub fn check(from: &Path, to: &Path) -> Result<()> {
    if !from.is_dir() {
        return Err(Error::invalid("The game folder is missing, so it cannot be moved."));
    }
    if path_key(from) == path_key(to) {
        return Err(Error::invalid("The game is already in that folder."));
    }
    if is_inside(to, from) {
        return Err(Error::invalid("Choose a folder outside the game's own folder."));
    }
    if to.exists() {
        let name = to
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        return Err(Error::invalid(format!("A folder named {name} is already there.")));
    }
    Ok(())
}

pub fn move_folder(from: &Path, to: &Path, cancel: &AtomicBool, progress: &dyn Fn(u64, u64)) -> Result<bool> {
    check(from, to)?;
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent).map_err(|e| Error::io("create", parent, e))?;
    }
    match fs::rename(from, to) {
        Ok(()) => return Ok(false),
        Err(e) if crosses_devices(&e) => {}
        Err(e) => return Err(in_use(from, e)),
    }

    let partial = partial_path(to);
    if partial.exists() {
        fs::remove_dir_all(&partial).map_err(|e| Error::io("clear", &partial, e))?;
    }
    if let Err(e) = copy_all(from, &partial, cancel, progress) {
        let _ = fs::remove_dir_all(&partial);
        return Err(e);
    }
    if let Err(e) = fs::rename(&partial, to) {
        let _ = fs::remove_dir_all(&partial);
        return Err(Error::io("move", &partial, e));
    }
    Ok(true)
}

pub fn note_partial(notes: &Path, game_id: &str, to: &Path) {
    let _ = fs::create_dir_all(notes);
    let _ = fs::write(notes.join(game_id), partial_path(to).to_string_lossy().as_bytes());
}

pub fn clear_note(notes: &Path, game_id: &str) {
    let _ = fs::remove_file(notes.join(game_id));
}

pub fn clean_partials(notes: &Path) -> usize {
    let Ok(entries) = fs::read_dir(notes) else { return 0 };
    let mut cleaned = 0;
    for entry in entries.flatten() {
        let note = entry.path();
        if let Ok(text) = fs::read_to_string(&note) {
            let partial = PathBuf::from(text.trim());
            let ours = partial
                .file_name()
                .is_some_and(|n| n.to_string_lossy().ends_with(PARTIAL_SUFFIX));
            if ours && partial.is_dir() {
                match fs::remove_dir_all(&partial) {
                    Ok(()) => cleaned += 1,
                    Err(e) => {
                        log::warn!("could not remove the unfinished move {}: {e}", partial.display());
                        continue;
                    }
                }
            }
        }
        let _ = fs::remove_file(&note);
    }
    cleaned
}

pub fn remove_old(from: &Path) -> bool {
    match fs::remove_dir_all(from) {
        Ok(()) => true,
        Err(e) => {
            log::warn!("could not remove the old folder {}: {e}", from.display());
            false
        }
    }
}

pub fn rebase(game: &mut Game, from: &Path, to: &Path) {
    let swap = |path: &mut PathBuf| {
        if let Ok(rest) = path.strip_prefix(from) {
            *path = if rest.as_os_str().is_empty() {
                to.to_path_buf()
            } else {
                to.join(rest)
            };
        }
    };
    swap(&mut game.install_dir);
    swap(&mut game.executable);
    if let Some(dir) = &mut game.working_dir {
        swap(dir);
    }
    if let Some(dir) = &mut game.save_dir {
        swap(dir);
    }
    for profile in &mut game.profiles {
        if let Some(exe) = &mut profile.executable {
            swap(exe);
        }
    }
}

fn partial_path(to: &Path) -> PathBuf {
    let mut name = to.file_name().unwrap_or_default().to_os_string();
    name.push(PARTIAL_SUFFIX);
    to.with_file_name(name)
}

fn crosses_devices(e: &io::Error) -> bool {
    e.kind() == io::ErrorKind::CrossesDevices
        || (cfg!(windows) && e.raw_os_error() == Some(17))
        || (cfg!(unix) && e.raw_os_error() == Some(18))
}

fn in_use(from: &Path, e: io::Error) -> Error {
    if matches!(e.kind(), io::ErrorKind::PermissionDenied) || matches!(e.raw_os_error(), Some(5 | 32)) {
        return Error::invalid("Some of the game's files are in use. Close anything using them and try again.");
    }
    Error::io("move", from, e)
}

fn copy_all(from: &Path, to: &Path, cancel: &AtomicBool, progress: &dyn Fn(u64, u64)) -> Result<()> {
    let mut entries = Vec::new();
    let mut total = 0u64;
    for entry in WalkDir::new(from).follow_links(false).min_depth(1) {
        let entry = entry.map_err(|e| {
            let path = e.path().unwrap_or(from).to_path_buf();
            Error::io("read", &path, e.into())
        })?;
        if entry.file_type().is_file()
            && let Ok(meta) = entry.metadata()
        {
            total += meta.len();
        }
        entries.push(entry);
    }

    fs::create_dir_all(to).map_err(|e| Error::io("create", to, e))?;
    let mut buffer = vec![0u8; BUFFER];
    let mut done = 0u64;
    let mut last = Instant::now();
    progress(0, total);
    for entry in entries {
        if cancel.load(Ordering::Relaxed) {
            return Err(Error::invalid(CANCELLED));
        }
        let rel = entry.path().strip_prefix(from).unwrap_or(entry.path());
        let dest = to.join(rel);
        let kind = entry.file_type();
        if kind.is_dir() {
            fs::create_dir_all(&dest).map_err(|e| Error::io("create", &dest, e))?;
            continue;
        }
        if !kind.is_file() && !kind.is_symlink() {
            continue;
        }
        let mut report = |bytes: u64| {
            if last.elapsed() >= Duration::from_millis(150) {
                last = Instant::now();
                progress(bytes, total);
            }
        };
        copy_file(entry.path(), &dest, &mut buffer, cancel, &mut done, &mut report)?;
    }
    progress(done, total.max(done));
    Ok(())
}

fn copy_file(
    from: &Path,
    to: &Path,
    buffer: &mut [u8],
    cancel: &AtomicBool,
    done: &mut u64,
    report: &mut dyn FnMut(u64),
) -> Result<()> {
    let mut source = File::open(from).map_err(|e| Error::io("read", from, e))?;
    let meta = source.metadata().map_err(|e| Error::io("read", from, e))?;
    let mut dest = File::create(to).map_err(|e| Error::io("write", to, e))?;
    let mut written = 0u64;
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err(Error::invalid(CANCELLED));
        }
        let n = source.read(buffer).map_err(|e| Error::io("read", from, e))?;
        if n == 0 {
            break;
        }
        dest.write_all(&buffer[..n]).map_err(|e| Error::io("write", to, e))?;
        written += n as u64;
        *done += n as u64;
        report(*done);
    }
    dest.flush().map_err(|e| Error::io("write", to, e))?;
    if written != meta.len() {
        return Err(Error::invalid(format!("{} did not copy completely.", from.display())));
    }
    if let Ok(modified) = meta.modified() {
        let _ = dest.set_modified(modified);
    }
    drop(dest);
    if meta.permissions().readonly() {
        let _ = fs::set_permissions(to, meta.permissions());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::LaunchProfile;

    fn game_at(dir: &Path) -> Game {
        let json = serde_json::json!({
            "id": "g",
            "name": "Game",
            "installDir": dir,
            "executable": dir.join("bin/game.exe"),
            "addedAt": 0,
        });
        serde_json::from_value(json).unwrap()
    }

    #[test]
    fn copies_everything_and_reports_progress() {
        let dir = tempfile::tempdir().unwrap();
        let from = dir.path().join("Game");
        fs::create_dir_all(from.join("bin/data")).unwrap();
        fs::write(from.join("bin/game.exe"), b"MZ program").unwrap();
        fs::write(from.join("bin/data/level.pak"), vec![7u8; 9000]).unwrap();
        fs::create_dir_all(from.join("empty")).unwrap();
        let to = dir.path().join("copy");
        let seen = std::cell::Cell::new((0, 0));
        copy_all(&from, &to, &AtomicBool::new(false), &|d, t| seen.set((d, t))).unwrap();
        assert_eq!(fs::read(to.join("bin/data/level.pak")).unwrap().len(), 9000);
        assert_eq!(fs::read(to.join("bin/game.exe")).unwrap(), b"MZ program");
        assert!(to.join("empty").is_dir());
        assert_eq!(seen.get(), (9010, 9010));
        assert_eq!(folder_size(&to), 9010);
    }

    #[test]
    fn cancelling_leaves_nothing_behind() {
        let dir = tempfile::tempdir().unwrap();
        let from = dir.path().join("Game");
        fs::create_dir_all(&from).unwrap();
        fs::write(from.join("a"), b"1").unwrap();
        let to = dir.path().join("copy");
        let cancel = AtomicBool::new(true);
        let result = copy_all(&from, &to, &cancel, &|_, _| {});
        assert_eq!(result.unwrap_err().to_string(), CANCELLED);
        assert!(from.join("a").is_file());
    }

    #[test]
    fn moves_on_the_same_drive_and_refuses_bad_targets() {
        let dir = tempfile::tempdir().unwrap();
        let from = dir.path().join("Game");
        fs::create_dir_all(&from).unwrap();
        fs::write(from.join("game.exe"), b"MZ").unwrap();
        let parent = dir.path().join("Library");
        let to = target(&from, &parent).unwrap();
        assert_eq!(to, parent.join("Game"));
        assert!(check(&from, &from).is_err());
        assert!(check(&from, &from.join("inner/Game")).is_err());
        let copied = move_folder(&from, &to, &AtomicBool::new(false), &|_, _| {}).unwrap();
        assert!(!copied);
        assert!(to.join("game.exe").is_file() && !from.exists());
        fs::create_dir_all(&from).unwrap();
        assert!(check(&from, &to).unwrap_err().to_string().contains("already there"));
    }

    #[test]
    fn cleans_up_unfinished_moves_only() {
        let dir = tempfile::tempdir().unwrap();
        let notes = dir.path().join("moving");
        let to = dir.path().join("Library/Game");
        let partial = partial_path(&to);
        fs::create_dir_all(partial.join("bin")).unwrap();
        fs::write(partial.join("bin/game.exe"), b"MZ").unwrap();
        note_partial(&notes, "g", &to);
        let keep = dir.path().join("Keep");
        fs::create_dir_all(&keep).unwrap();
        fs::write(notes.join("bad"), keep.to_string_lossy().as_bytes()).unwrap();
        assert_eq!(clean_partials(&notes), 1);
        assert!(!partial.exists() && keep.is_dir());
        assert_eq!(fs::read_dir(&notes).unwrap().count(), 0);
        note_partial(&notes, "h", &to);
        clear_note(&notes, "h");
        assert_eq!(clean_partials(&notes), 0);
    }

    #[test]
    fn rebases_paths_inside_the_game_folder_only() {
        let old = Path::new("C:/Games/Game");
        let new = Path::new("D:/Library/Game");
        let mut game = game_at(old);
        game.save_dir = Some(old.join("Saved"));
        game.working_dir = Some(PathBuf::from("C:/Elsewhere"));
        game.profiles.push(LaunchProfile {
            id: "p".into(),
            name: "DX11".into(),
            launch_args: String::new(),
            executable: Some(old.join("bin/dx11.exe")),
            env: Vec::new(),
        });
        rebase(&mut game, old, new);
        assert_eq!(game.install_dir, new);
        assert_eq!(game.executable, new.join("bin/game.exe"));
        assert_eq!(game.save_dir, Some(new.join("Saved")));
        assert_eq!(game.working_dir, Some(PathBuf::from("C:/Elsewhere")));
        assert_eq!(game.profiles[0].executable, Some(new.join("bin/dx11.exe")));
        assert!(is_inside(Path::new("C:/Games/Game/x"), old));
        assert!(!is_inside(Path::new("C:/Games/Game 2"), old));
    }
}
