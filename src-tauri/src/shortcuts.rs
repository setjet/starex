use std::path::PathBuf;

use serde::Deserialize;
use starex_core::model::Game;
use starex_core::saves;

pub const SCHEME: &str = if starex_core::TEST_BUILD.is_some() {
    "starex-test"
} else {
    "starex"
};

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Place {
    Desktop,
    StartMenu,
}

pub fn link(game_id: &str) -> String {
    format!("{SCHEME}://play/{game_id}")
}

pub fn requested_game<I: IntoIterator<Item = String>>(args: I) -> Option<String> {
    let args: Vec<String> = args.into_iter().collect();
    let id = args
        .iter()
        .position(|a| a == "--play")
        .and_then(|i| args.get(i + 1).cloned())
        .or_else(|| args.iter().find_map(|a| game_from_link(a)))?;
    valid_id(&id).then_some(id)
}

pub fn game_from_link(url: &str) -> Option<String> {
    let rest = url.strip_prefix(&format!("{SCHEME}://play/"))?;
    let id = rest.trim_end_matches('/').to_owned();
    valid_id(&id).then_some(id)
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric())
}

fn starex_program() -> Result<PathBuf, String> {
    if let Some(appimage) = std::env::var_os("APPIMAGE") {
        return Ok(PathBuf::from(appimage));
    }
    std::env::current_exe().map_err(|e| format!("Could not find Starex's own program: {e}"))
}

pub fn create(game: &Game, place: Place) -> Result<PathBuf, String> {
    let name = saves::folder_name(&game.name);
    platform::create(game, place, &name, &starex_program()?)
}

pub fn refresh(game: &Game) {
    let Ok(starex) = starex_program() else { return };
    platform::refresh(game, &saves::folder_name(&game.name), &starex);
}

#[cfg(windows)]
mod platform {
    use super::*;
    use std::path::Path;
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile,
        STGM_READ,
    };
    use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};
    use windows::core::{HSTRING, Interface};

    fn folder(place: Place) -> Result<PathBuf, String> {
        Ok(match place {
            Place::Desktop => dirs::desktop_dir().ok_or("Could not find your desktop folder.")?,
            Place::StartMenu => dirs::data_dir()
                .ok_or("Could not find your Start menu folder.")?
                .join(r"Microsoft\Windows\Start Menu\Programs\Starex Games"),
        })
    }

    pub fn refresh(game: &Game, name: &str, starex: &Path) {
        for place in [Place::Desktop, Place::StartMenu] {
            let Ok(folder) = folder(place) else { continue };
            let file = folder.join(format!("{name}.lnk"));
            if !file.is_file() {
                continue;
            }
            let (file_c, starex_c, game_c) = (file.clone(), starex.to_path_buf(), game.clone());
            let result = std::thread::spawn(move || {
                if points_to(&file_c, &game_c.id) {
                    write_link(&file_c, &starex_c, &game_c)
                } else {
                    Ok(())
                }
            })
            .join();
            if let Ok(Err(e)) = result {
                log::warn!("could not refresh the shortcut {}: {e}", file.display());
            }
        }
    }

    fn points_to(file: &Path, game_id: &str) -> bool {
        // SAFETY: COM is initialised for this thread and released at the end; the path is a valid,
        // null-terminated HSTRING that outlives the call, and the argument buffer is owned here.
        unsafe {
            let initialised = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
            let result = (|| -> windows::core::Result<String> {
                let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
                link.cast::<IPersistFile>()?
                    .Load(&HSTRING::from(file.as_os_str()), STGM_READ)?;
                let mut args = [0u16; 1024];
                link.GetArguments(&mut args)?;
                let end = args.iter().position(|&c| c == 0).unwrap_or(args.len());
                Ok(String::from_utf16_lossy(&args[..end]))
            })();
            if initialised {
                CoUninitialize();
            }
            result.is_ok_and(|args| args.trim() == format!("--play {game_id}"))
        }
    }

    pub fn create(game: &Game, place: Place, name: &str, starex: &Path) -> Result<PathBuf, String> {
        let folder = folder(place)?;
        std::fs::create_dir_all(&folder).map_err(|e| format!("Could not create {}: {e}", folder.display()))?;
        let file = folder.join(format!("{name}.lnk"));

        let (file_c, starex_c, game_c) = (file.clone(), starex.to_path_buf(), game.clone());
        std::thread::spawn(move || write_link(&file_c, &starex_c, &game_c))
            .join()
            .map_err(|_| "Creating the shortcut failed unexpectedly.".to_owned())??;
        Ok(file)
    }

    fn write_link(file: &Path, starex: &Path, game: &Game) -> Result<(), String> {
        // SAFETY: COM is initialised for this thread and released at the end; every pointer
        // passed in is a valid, null-terminated HSTRING that outlives the call.
        unsafe {
            let initialised = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
            let result = (|| -> windows::core::Result<()> {
                let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
                link.SetPath(&HSTRING::from(starex.as_os_str()))?;
                link.SetArguments(&HSTRING::from(format!("--play {}", game.id)))?;
                link.SetDescription(&HSTRING::from(format!("Play {} with Starex", game.name)))?;
                if let Some(dir) = starex.parent() {
                    link.SetWorkingDirectory(&HSTRING::from(dir.as_os_str()))?;
                }
                let icon = if game.executable.is_file() {
                    &game.executable
                } else {
                    starex
                };
                link.SetIconLocation(&HSTRING::from(icon.as_os_str()), 0)?;
                link.cast::<IPersistFile>()?
                    .Save(&HSTRING::from(file.as_os_str()), true)
            })();
            if initialised {
                CoUninitialize();
            }
            result.map_err(|e| format!("Could not create the shortcut: {e}"))
        }
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use super::*;
    use std::path::Path;

    pub fn create(game: &Game, place: Place, name: &str, starex: &Path) -> Result<PathBuf, String> {
        let (folder, file_name) = match place {
            Place::Desktop => (
                dirs::desktop_dir().ok_or("Could not find your desktop folder.")?,
                format!("{name}.desktop"),
            ),
            Place::StartMenu => (
                dirs::data_dir()
                    .ok_or("Could not find your applications folder.")?
                    .join("applications"),
                format!("starex-{}.desktop", game.id),
            ),
        };
        std::fs::create_dir_all(&folder).map_err(|e| format!("Could not create {}: {e}", folder.display()))?;
        let icon = game
            .artwork
            .icon
            .as_ref()
            .or(game.artwork.cover.as_ref())
            .map(|p| p.display().to_string())
            .unwrap_or_else(|| "starex".into());
        let entry = format!(
            "[Desktop Entry]\nType=Application\nName={}\nComment=Play {} with Starex\nExec=\"{}\" --play {}\nIcon={icon}\nTerminal=false\nCategories=Game;\n",
            game.name.replace('\n', " "),
            game.name.replace('\n', " "),
            starex.display(),
            game.id
        );
        let file = folder.join(file_name);
        std::fs::write(&file, entry).map_err(|e| format!("Could not save the shortcut: {e}"))?;
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755));
        Ok(file)
    }

    pub fn refresh(_: &Game, _: &str, _: &Path) {}
}

#[cfg(not(any(windows, target_os = "linux")))]
mod platform {
    use super::*;
    use std::path::Path;

    pub fn refresh(_: &Game, _: &str, _: &Path) {}

    pub fn create(_: &Game, _: Place, _: &str, _: &Path) -> Result<PathBuf, String> {
        Err("On macOS, use Copy launch link and open it from Spotlight, a browser or a Stream Deck.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_launch_requests() {
        let args = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(
            requested_game(args(&["starex.exe", "--play", "abc123"])),
            Some("abc123".into())
        );
        assert_eq!(
            requested_game(args(&["starex.exe", "starex://play/abc123/"])),
            Some("abc123".into())
        );
        assert_eq!(requested_game(args(&["starex.exe", "--play", "../evil"])), None);
        assert_eq!(requested_game(args(&["starex.exe"])), None);
        assert_eq!(link("abc"), "starex://play/abc");
    }
}
