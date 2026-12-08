//! [`Places`] on Unix: the home is `HOME`, the daemon's folder `~/.localixd`, the cache
//! `$XDG_CACHE_HOME`, else `~/Library/Caches` on macOS and `~/.cache` elsewhere, and the base
//! environment the variables a Unix program reads to run as the person.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};

use super::Unix;
use crate::places::{BrowserFolder, PathStyle, Places};

/// The variables every program the daemon starts for the person sees (S3). `BROWSER` is the
/// browser the person chose, which a program that signs in through one opens where no desktop
/// says which.
const BASE: [&str; 20] = [
    "PATH",
    "HOME",
    "USER",
    "LOGNAME",
    "SHELL",
    "LANG",
    "LC_*",
    "TMPDIR",
    "TERM",
    "BROWSER",
    "XDG_*",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "no_proxy",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
    "NODE_EXTRA_CA_CERTS",
];

/// The Chromium browsers' own folders on macOS, under `~/Library/Application Support`.
const MACOS_BROWSERS: [(&str, &str); 10] = [
    ("Google Chrome", "Google/Chrome"),
    ("Google Chrome Beta", "Google/Chrome Beta"),
    ("Google Chrome Dev", "Google/Chrome Dev"),
    ("Google Chrome Canary", "Google/Chrome Canary"),
    ("Google Chrome for Testing", "Google/Chrome for Testing"),
    ("Chromium", "Chromium"),
    ("Brave", "BraveSoftware/Brave-Browser"),
    ("Microsoft Edge", "Microsoft Edge"),
    ("Arc", "Arc/User Data"),
    ("Vivaldi", "Vivaldi"),
];

/// The Chromium browsers' own folders on Linux and the other Unix systems, under `~/.config`.
const LINUX_BROWSERS: [(&str, &str); 7] = [
    ("Google Chrome", "google-chrome"),
    ("Google Chrome Beta", "google-chrome-beta"),
    ("Google Chrome Dev", "google-chrome-unstable"),
    ("Chromium", "chromium"),
    ("Brave", "BraveSoftware/Brave-Browser"),
    ("Microsoft Edge", "microsoft-edge"),
    ("Vivaldi", "vivaldi"),
];

impl Places for Unix {
    fn environment() -> BTreeMap<String, String> {
        std::env::vars().collect()
    }

    fn home(env: &BTreeMap<String, String>) -> Option<&str> {
        env.get("HOME").map(String::as_str)
    }

    fn home_variables() -> &'static [&'static str] {
        &["HOME"]
    }

    fn state_dir(env: &BTreeMap<String, String>) -> PathBuf {
        Path::new(Self::home(env).unwrap_or("/")).join(".localixd")
    }

    fn cache_dir(env: &BTreeMap<String, String>, person: &Path) -> PathBuf {
        match env.get("XDG_CACHE_HOME") {
            Some(caches) if Path::new(caches).is_absolute() => PathBuf::from(caches),
            _ if cfg!(target_os = "macos") => person.join("Library/Caches"),
            _ => person.join(".cache"),
        }
    }

    fn base_environment() -> &'static [&'static str] {
        &BASE
    }

    fn path_style() -> PathStyle {
        PathStyle::Posix
    }

    fn real(path: &Path) -> io::Result<PathBuf> {
        std::fs::canonicalize(path)
    }

    fn browser_folders(person: &Path) -> Vec<BrowserFolder> {
        let (under, browsers): (&str, &[(&'static str, &str)]) = if cfg!(target_os = "macos") {
            ("Library/Application Support", &MACOS_BROWSERS)
        } else {
            (".config", &LINUX_BROWSERS)
        };
        (browsers.iter())
            .map(|(name, folder)| BrowserFolder {
                name,
                folder: person.join(under).join(folder),
            })
            .collect()
    }
}
