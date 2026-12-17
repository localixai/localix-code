//! Opening a file on this Mac in its default app safely: regular non-executable files open with
//! their registered app, while executables, bundles (`.app`), scripts and installers are revealed
//! in Finder instead so untrusted paths can never launch arbitrary code.

use std::os::unix::fs::PermissionsExt as _;
use std::path::Path;

use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt as _;

/// Extensions that can execute code or install software when opened by LaunchServices.
const BLOCKED_EXTENSIONS: &[&str] = &[
    "action",
    "app",
    "applescript",
    "bash",
    "bat",
    "bin",
    "cmd",
    "command",
    "csh",
    "desktop",
    "dmg",
    "exe",
    "fish",
    "jar",
    "ksh",
    "mpkg",
    "msi",
    "osa",
    "osascript",
    "pkg",
    "ps1",
    "run",
    "scpt",
    "scptd",
    "sh",
    "tool",
    "vbs",
    "workflow",
    "zsh",
];

/// Whether `path` is a regular, non-executable file with a non-executable extension.
pub(crate) fn safe_to_open(path: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() || (meta.permissions().mode() & 0o111) != 0 {
        return false;
    }
    let blocked = path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| {
            let lower = ext.to_ascii_lowercase();
            BLOCKED_EXTENSIONS.contains(&lower.as_str())
        });
    !blocked
}

/// Opens a regular non-executable file in its default app, or reveals it in Finder when blocked.
#[tauri::command]
pub(crate) fn open_safe_path(app: AppHandle, path: String) -> Result<(), String> {
    let canon = std::fs::canonicalize(&path).map_err(|why| format!("{path}: {why}"))?;
    if !safe_to_open(&canon) {
        return app
            .opener()
            .reveal_item_in_dir(&canon)
            .map_err(|why| why.to_string());
    }
    app.opener()
        .open_path(canon.to_string_lossy(), None::<&str>)
        .map_err(|why| why.to_string())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use std::os::unix::fs::PermissionsExt as _;

    use super::safe_to_open;

    #[test]
    fn blocks_executables_scripts_and_bundles_but_allows_plain_files() {
        let dir = std::env::temp_dir().join(format!("localix-open-safe-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("Bad.app")).unwrap();
        let plain = dir.join("notes.txt");
        let script = dir.join("run.command");
        let exec = dir.join("tool.txt");
        std::fs::write(&plain, "hello").unwrap();
        std::fs::write(&script, "#!/bin/sh\necho hi\n").unwrap();
        std::fs::write(&exec, "hello").unwrap();
        std::fs::set_permissions(&plain, std::fs::Permissions::from_mode(0o644)).unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o644)).unwrap();
        std::fs::set_permissions(&exec, std::fs::Permissions::from_mode(0o755)).unwrap();

        assert!(safe_to_open(&plain));
        assert!(!safe_to_open(&script));
        assert!(!safe_to_open(&exec));
        assert!(!safe_to_open(&dir.join("Bad.app")));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
