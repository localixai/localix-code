//! The plugin's build step: its commands' permissions and, on Android, its Kotlin library. The
//! build's update channel (`LOCALIX_CODE_CHANNEL`) is the update crate's (`../../update/build.rs`).

/// The plugin's commands, each with its generated permission: the page's kept
/// secrets (`src/commands.rs`), the app's own updates, the downloads, the notices,
/// what another app shared and the last chats. What the Rust side asks of Kotlin (`paths`,
/// `seal`, `installApk`…) is no command of the page's and has no permission.
const COMMANDS: &[&str] = &[
    "kept_read",
    "kept_write",
    "update_state",
    "update_check",
    "update_app",
    "download_begin",
    "download_write",
    "download_finish",
    "download_abort",
    "download_open",
    "download_share",
    "notices",
    "working",
    "shared",
    "recents",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}
