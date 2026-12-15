//! The systems the app runs on, as strategies: each one file here, each implementing [`Platform`]
//! (what it attaches to the app and what capabilities it tells the page). Which one is built is
//! chosen here alone; nothing else in the shell names a system.

use tauri::{AppHandle, Builder, RunEvent, Wry};

#[cfg(target_os = "android")]
mod android;
#[cfg(target_os = "ios")]
mod ios;
#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "windows")]
mod windows;

/// One system's part of the app.
pub(crate) trait Platform {
    /// What the system attaches to the app: its plugins, its window's own drawing.
    fn attach(builder: Builder<Wry>) -> Builder<Wry>;
    /// What the system does as the app runs (its icon pressed again, its end); nothing by default.
    fn ran(_app: &AppHandle, _event: &RunEvent) {}
    /// What the page may use here, by the names the page knows (`host/platform/shell.ts`).
    const CAPABILITIES: &'static [&'static str];
}

#[cfg(target_os = "android")]
pub(crate) use android::Android as Current;
#[cfg(target_os = "ios")]
pub(crate) use ios::Ios as Current;
#[cfg(target_os = "linux")]
pub(crate) use linux::Linux as Current;
#[cfg(target_os = "macos")]
pub(crate) use macos::Macos as Current;
#[cfg(target_os = "windows")]
pub(crate) use windows::Windows as Current;

/// The script that tells the page its capabilities before it runs (`LocalixShell`).
pub(crate) fn capabilities_script(capabilities: &[&str]) -> String {
    let listed: Vec<String> = capabilities.iter().map(|one| format!("{one:?}")).collect();
    format!(
        "Object.defineProperty(window, 'LocalixShell', {{ value: Object.freeze({{ capabilities: Object.freeze([{}]) }}) }});",
        listed.join(", ")
    )
}

#[cfg(test)]
mod tests {
    use super::capabilities_script;

    #[test]
    fn the_page_is_told_each_capability_by_name() {
        let script = capabilities_script(&["links", "haptics"]);
        assert!(script.contains("capabilities: Object.freeze([\"links\", \"haptics\"])"));
        assert!(script.starts_with("Object.defineProperty(window, 'LocalixShell'"));
    }
}
