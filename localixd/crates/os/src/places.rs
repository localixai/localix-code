//! The port of where things are: the person's home, the daemon's own folder and the cache, read
//! from the daemon's environment as this system names them, and which of its variables every
//! program the daemon starts for the person is given (S3's base set). The pure crates are handed
//! these as data, never the names of the variables. And where the person's Chromium browsers keep
//! their own folders, for a native messaging host's file (Localix Code for Chrome).

use std::collections::BTreeMap;
use std::io;
use std::path::{Path, PathBuf};

/// How a system writes a path: what the composition root tells the core as data (R6), so the
/// core reads a folder a client names as this system's own absolute path.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PathStyle {
    /// `/…`, `/`-separated.
    Posix,
    /// `C:\…` or `\\server\share\…`, `\`-separated, names alike in any case.
    Windows,
}

/// Where the person's things are, on this system.
pub trait Places {
    /// The daemon's own environment, read once at start, each variable by the name this
    /// system's programs read it by (on Windows, where a name's case means nothing, in capitals:
    /// `Path` is `PATH`).
    fn environment() -> BTreeMap<String, String>;

    /// The person's home as `env` names it, as it is written there (an empty one included);
    /// none when it names none.
    fn home(env: &BTreeMap<String, String>) -> Option<&str>;

    /// The variables that say where the person's home and settings are: a program started for
    /// them needs these to find its own.
    fn home_variables() -> &'static [&'static str];

    /// The daemon's own folder when nothing names another: `.localixd` in the home.
    fn state_dir(env: &BTreeMap<String, String>) -> PathBuf;

    /// The person's cache folder, `person` being their home's real path.
    fn cache_dir(env: &BTreeMap<String, String>, person: &Path) -> PathBuf;

    /// The variables of the daemon's environment every program it starts for the person sees
    /// (S3): what a program needs to run as them, find their home and reach the network through
    /// their proxy. A trailing `*` is a prefix.
    fn base_environment() -> &'static [&'static str];

    /// How this system writes a path.
    fn path_style() -> PathStyle;

    /// `path` with every link followed, as this system's own absolute path, the one a client is
    /// told and a grant's folders are compared in: on Windows `C:\…` with an upper-case drive or
    /// `\\server\share\…`, never the verbatim `\\?\` form the system's own call gives.
    ///
    /// # Errors
    /// What reading the path fails with: nothing there, no access.
    fn real(path: &Path) -> io::Result<PathBuf>;

    /// The folders the person's Chromium browsers keep their settings in on this system, each
    /// with the browser's name, `person` being their home: a browser looks for a native messaging
    /// host's file in `NativeMessagingHosts` there. Each browser this system has a folder for,
    /// installed or not; none where browsers find hosts another way (Windows: the registry).
    fn browser_folders(person: &Path) -> Vec<BrowserFolder>;
}

/// A Chromium browser's own folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BrowserFolder {
    /// How the person knows it: `Google Chrome`, `Brave`.
    pub name: &'static str,
    /// Its folder, inside the person's home.
    pub folder: PathBuf,
}
