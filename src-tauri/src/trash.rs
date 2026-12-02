use std::path::{Component, Path};

pub fn check(folder: &Path, data_dir: &Path) -> Result<(), String> {
    guard(folder, data_dir, 2, "delete")
}

pub fn check_movable(folder: &Path, data_dir: &Path) -> Result<(), String> {
    guard(folder, data_dir, 1, "move")
}

fn guard(folder: &Path, data_dir: &Path, min_depth: usize, verb: &str) -> Result<(), String> {
    let refuse = || {
        Err(format!(
            "Starex will not {verb} {} because it is not just a game's folder.",
            folder.display()
        ))
    };
    if !folder.is_absolute() {
        return refuse();
    }
    let depth = folder
        .components()
        .filter(|c| matches!(c, Component::Normal(_)))
        .count();
    if depth < min_depth {
        return refuse();
    }
    let same = |a: &Path, b: &Path| a.to_string_lossy().eq_ignore_ascii_case(&b.to_string_lossy());
    let inside = |inner: &Path, outer: &Path| {
        inner
            .to_string_lossy()
            .to_ascii_lowercase()
            .starts_with(&outer.to_string_lossy().to_ascii_lowercase())
    };
    let protected = [
        dirs::home_dir(),
        dirs::desktop_dir(),
        dirs::document_dir(),
        dirs::download_dir(),
        dirs::picture_dir(),
        dirs::video_dir(),
        dirs::audio_dir(),
        dirs::data_dir(),
        dirs::data_local_dir(),
        dirs::config_dir(),
        std::env::var_os("ProgramFiles").map(Into::into),
        std::env::var_os("ProgramFiles(x86)").map(Into::into),
        std::env::var_os("SystemRoot").map(Into::into),
    ];
    if protected.iter().flatten().any(|p| same(p, folder)) {
        return refuse();
    }
    if inside(data_dir, folder) || inside(folder, data_dir) {
        return refuse();
    }
    if let Some(system) = std::env::var_os("SystemRoot")
        && inside(folder, Path::new(&system))
    {
        return refuse();
    }
    Ok(())
}

pub fn delete(folder: &Path) -> Result<(), String> {
    if !folder.exists() {
        return Ok(());
    }
    #[cfg(windows)]
    {
        recycle(folder)
    }
    #[cfg(not(windows))]
    {
        std::fs::remove_dir_all(folder).map_err(|e| format!("Could not delete {}: {e}", folder.display()))
    }
}

#[cfg(windows)]
fn recycle(folder: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::UI::Shell::{
        FO_DELETE, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, SHFILEOPSTRUCTW, SHFileOperationW,
    };
    use windows::core::PCWSTR;

    let mut from: Vec<u16> = folder.as_os_str().encode_wide().collect();
    from.extend([0, 0]);
    let mut op = SHFILEOPSTRUCTW {
        wFunc: FO_DELETE,
        pFrom: PCWSTR(from.as_ptr()),
        fFlags: (FOF_ALLOWUNDO.0 | FOF_NOCONFIRMATION.0 | FOF_NOERRORUI.0 | FOF_SILENT.0) as u16,
        ..Default::default()
    };
    // SAFETY: `op` points at `from`, which lives until the call returns.
    let code = unsafe { SHFileOperationW(&mut op) };
    if code != 0 || op.fAnyOperationsAborted.as_bool() || folder.exists() {
        return Err(format!(
            "Could not move {} to the Recycle Bin. A file in it may be open in another program.",
            folder.display()
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_folders_that_are_not_just_a_game() {
        let data = std::env::temp_dir().join("starex-trash-data");
        let home = dirs::home_dir().unwrap();
        assert!(check(Path::new("relative/game"), &data).is_err());
        assert!(check(&home, &data).is_err());
        assert!(check(&data, &data).is_err());
        assert!(check(&data.join("artwork"), &data).is_err());
        assert!(check(home.parent().unwrap(), &data).is_err());
        let root = home.ancestors().last().unwrap().to_path_buf();
        assert!(check(&root, &data).is_err());
        assert!(check(&root.join("Games"), &data).is_err());
        assert!(check(&home.join("Games").join("Some Game"), &data).is_ok());
        assert!(check_movable(&root.join("Some Game"), &data).is_ok());
        assert!(check_movable(&root, &data).is_err());
        assert!(check_movable(&home, &data).is_err());
    }

    #[test]
    #[ignore]
    fn deletes_a_folder() {
        let dir = std::env::temp_dir().join(format!("starex-trash-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("Data")).unwrap();
        std::fs::write(dir.join("Game.exe"), b"MZ").unwrap();
        delete(&dir).unwrap();
        assert!(!dir.exists());
        delete(&dir).unwrap();
    }
}
