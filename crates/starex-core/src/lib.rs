pub const TEST_BUILD: Option<&str> = option_env!("STAREX_TEST_BUILD");

pub mod antivirus;
pub mod binary;
pub mod error;
pub mod inspect;
pub mod launch;
pub mod library;
pub mod manifest;
pub mod model;
pub mod mods;
pub mod pe;
pub mod relocate;
pub mod runtimes;
pub mod savedb;
pub mod saves;
pub mod settings;
pub mod stores;
mod util;
pub mod verify;

pub use error::{Error, Result};
pub use util::now_secs;
