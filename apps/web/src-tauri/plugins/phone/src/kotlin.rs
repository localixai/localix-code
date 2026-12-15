//! The Kotlin classes this crate's Tauri plugins register on Android, one per plugin: the phone's
//! (`localix-phone`, `PhonePlugin.kt`) and the in-app browser's (`localix-pages`,
//! `PagesPlugin.kt`). Tauri keys a plugin's Kotlin side by the plugin's name, so a second class
//! registered under one name replaces the first and every command of that plugin reaches it: each
//! class is registered here alone, from one table a test holds to one class a name.

/// The phone plugin's name.
pub(crate) const PHONE: &str = "localix-phone";
/// The in-app browser's plugin's name.
pub(crate) const PAGES: &str = "localix-pages";

/// Each Tauri plugin of the crate and its Kotlin class.
#[cfg(any(target_os = "android", test))]
pub(crate) const KOTLIN: &[(&str, &str)] = &[(PHONE, "PhonePlugin"), (PAGES, "PagesPlugin")];

/// The Kotlin class of plugin `name`.
#[cfg(any(target_os = "android", test))]
pub(crate) fn class_of(name: &str) -> Option<&'static str> {
    KOTLIN
        .iter()
        .find(|(one, _)| *one == name)
        .map(|(_, class)| *class)
}

/// The Kotlin side's package, where Tauri finds the classes.
#[cfg(target_os = "android")]
const ANDROID_PACKAGE: &str = "ai.localix.code.phone";

/// Registers plugin `name`'s Kotlin class, by the table.
#[cfg(target_os = "android")]
pub(crate) fn register(
    api: &tauri::plugin::PluginApi<tauri::Wry, ()>,
    name: &str,
) -> Result<tauri::plugin::PluginHandle<tauri::Wry>, Box<dyn std::error::Error>> {
    let class = class_of(name).ok_or_else(|| format!("no Kotlin class for {name}"))?;
    Ok(api.register_android_plugin(ANDROID_PACKAGE, class)?)
}

#[cfg(test)]
#[path = "kotlin_tests.rs"]
mod tests;
