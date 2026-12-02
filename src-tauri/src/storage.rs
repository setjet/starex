use std::path::Path;

use serde::Serialize;
use starex_core::relocate::path_key;
use sysinfo::Disks;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Drive {
    pub mount: String,
    pub name: String,
    pub total: u64,
    pub free: u64,
}

pub struct DriveList(Vec<(String, Drive)>);

impl DriveList {
    pub fn load() -> Self {
        let disks = Disks::new_with_refreshed_list();
        let mut list: Vec<(String, Drive)> = disks
            .list()
            .iter()
            .map(|d| {
                let mount = d.mount_point().display().to_string();
                let label = d.name().to_string_lossy().trim().to_owned();
                let short = mount.trim_end_matches(['\\', '/']).to_owned();
                let name = if cfg!(windows) {
                    if label.is_empty() {
                        short
                    } else {
                        format!("{label} ({short})")
                    }
                } else if label.is_empty() || mount == "/" {
                    mount.clone()
                } else {
                    label
                };
                (
                    path_key(d.mount_point()),
                    Drive {
                        mount,
                        name,
                        total: d.total_space(),
                        free: d.available_space(),
                    },
                )
            })
            .collect();
        list.sort_by_key(|(key, _)| std::cmp::Reverse(key.len()));
        list.dedup_by(|a, b| a.0 == b.0);
        Self(list)
    }

    pub fn find(&self, path: &Path) -> Option<&Drive> {
        let key = path_key(path);
        self.0
            .iter()
            .find(|(mount, _)| mount.is_empty() || key == *mount || key.starts_with(&format!("{mount}/")))
            .map(|(_, drive)| drive)
    }
}
