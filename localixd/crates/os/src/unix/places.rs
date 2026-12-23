//! [`Places`] on Unix: the home is `HOME`, the daemon's folder `~/.localixd`, the cache
//! `$XDG_CACHE_HOME`, else `~/Library/Caches` on macOS and `~/.cache` elsewhere, and the base
//! environment the variables a Unix program reads to run as the person.

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};

use super::Unix;
use crate::files::PrivateFiles as _;
use crate::places::{PathStyle, Places, variables};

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

/// What macOS lets a path start with and still name the same file, kept by the system's own call
/// for a real path: a word on how links are resolved, then the data volume's mount point, whose
/// folders the root shows as its own. In the order they may stand in a path.
const MACOS_PREFIXES: [&str; 2] = ["/.nofollow", "/System/Volumes/Data"];

/// `real` by the one name a person sees for it: without each of [`MACOS_PREFIXES`], where what is
/// left is the same file. Paths are compared as they are written (a grant's folders, the daemon's
/// own), so a file has one real path.
fn plain(mut real: PathBuf) -> PathBuf {
    for prefix in MACOS_PREFIXES {
        if let Ok(rest) = real.strip_prefix(prefix) {
            let shown = Path::new("/").join(rest);
            let same = Unix::entry_id(&shown)
                .is_ok_and(|shown| Unix::entry_id(&real).is_ok_and(|real| real == shown));
            if same {
                real = shown;
            }
        }
    }
    real
}

impl Places for Unix {
    fn environment() -> BTreeMap<String, String> {
        variables().collect()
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
        let real = std::fs::canonicalize(path)?;
        Ok(if cfg!(target_os = "macos") {
            plain(real)
        } else {
            real
        })
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, reason = "test code: a failure is the test's")]

    use super::*;

    /// macOS reaches the data volume by its mount point beside the root, and any path under a
    /// prefix that says how its links are resolved: names the system's own call leaves as they
    /// are, and a folder has one real path whichever it was named by.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_folder_has_one_real_path_however_macos_names_it() {
        let dir = tempfile::TempDir::new().unwrap();
        let real = Unix::real(dir.path()).unwrap();
        for prefix in [
            "/System/Volumes/Data",
            "/.nofollow",
            "/.nofollow/System/Volumes/Data",
        ] {
            let named = format!("{prefix}{}", real.display());
            assert_eq!(Unix::real(Path::new(&named)).unwrap(), real, "{named}");
        }
        // The mount point itself is a folder of its own, not another name of the root.
        let mount = Path::new("/System/Volumes/Data");
        assert_eq!(Unix::real(mount).unwrap(), mount);
    }
}
