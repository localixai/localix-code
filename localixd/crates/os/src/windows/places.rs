//! [`Places`] on Windows: a variable's name means the same in any case, so the daemon's
//! environment is read with every name in capitals (`Path` is `PATH`); the home is
//! `USERPROFILE`, the daemon's folder `%LOCALAPPDATA%\localixd`, the cache `%LOCALAPPDATA%\Temp`
//! (the system's own place for what may be thrown away, apart from the daemon's folder), and the
//! base environment the variables a Windows program needs to run as the person: without
//! `SYSTEMROOT` many do not start at all.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use super::Windows;
use crate::places::{BrowserFolder, Places};

/// The variables every program the daemon starts for the person sees (S3).
const BASE: [&str; 33] = [
    "PATH",
    "PATHEXT",
    "SYSTEMROOT",
    "SYSTEMDRIVE",
    "WINDIR",
    "COMSPEC",
    "USERPROFILE",
    "HOMEDRIVE",
    "HOMEPATH",
    "APPDATA",
    "LOCALAPPDATA",
    "PROGRAM*",
    "COMMONPROGRAM*",
    "ALLUSERSPROFILE",
    "PUBLIC",
    "USERNAME",
    "USERDOMAIN",
    "COMPUTERNAME",
    "TEMP",
    "TMP",
    "OS",
    "PROCESSOR_*",
    "NUMBER_OF_PROCESSORS",
    "PSMODULEPATH",
    "LANG",
    "LC_*",
    "TERM",
    "BROWSER",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "NO_PROXY",
    "SSL_CERT_*",
    "NODE_EXTRA_CA_CERTS",
];

/// The variables that say where the person's home and settings are.
const HOME: [&str; 5] = [
    "USERPROFILE",
    "HOMEDRIVE",
    "HOMEPATH",
    "APPDATA",
    "LOCALAPPDATA",
];

/// The person's local application data: `LOCALAPPDATA` when absolute, else its usual place in
/// the home.
fn local_data(env: &BTreeMap<String, String>) -> PathBuf {
    match env.get("LOCALAPPDATA") {
        Some(local) if Path::new(local).is_absolute() => PathBuf::from(local),
        _ => Path::new(Windows::home(env).unwrap_or(r"C:\"))
            .join("AppData")
            .join("Local"),
    }
}

impl Places for Windows {
    fn environment() -> BTreeMap<String, String> {
        std::env::vars()
            .map(|(name, value)| (name.to_uppercase(), value))
            .collect()
    }

    fn home(env: &BTreeMap<String, String>) -> Option<&str> {
        env.get("USERPROFILE").map(String::as_str)
    }

    fn home_variables() -> &'static [&'static str] {
        &HOME
    }

    fn state_dir(env: &BTreeMap<String, String>) -> PathBuf {
        local_data(env).join("localixd")
    }

    fn cache_dir(env: &BTreeMap<String, String>, _person: &Path) -> PathBuf {
        local_data(env).join("Temp")
    }

    fn base_environment() -> &'static [&'static str] {
        &BASE
    }

    // A browser on Windows finds a native messaging host through the registry, not a folder.
    fn browser_folders(_person: &Path) -> Vec<BrowserFolder> {
        Vec::new()
    }
}
