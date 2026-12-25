//! What a server holds: the versions of its Ubuntu, Node.js and localixd, kept in its folder as
//! `versions.json` by the steps that bring them. The agents are localixd's to list.

use std::fs;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::servers::write_whole;

/// The file in a server's folder.
const FILE: &str = "versions.json";

/// What one server holds; a version not known is absent.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Held {
    /// Ubuntu's version.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ubuntu: Option<String>,
    /// Node.js's version.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub node: Option<String>,
    /// localixd's version.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub localixd: Option<String>,
}

/// What the server in folder `dir` holds.
pub fn read(dir: &Path) -> Held {
    fs::read_to_string(dir.join(FILE))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

/// Changes what a server is said to hold.
pub fn change(dir: &Path, change: impl FnOnce(&mut Held)) -> io::Result<()> {
    let mut held = read(dir);
    change(&mut held);
    let text = serde_json::to_string_pretty(&held).map_err(io::Error::other)?;
    fs::create_dir_all(dir)?;
    write_whole(&dir.join(FILE), text.as_bytes(), false)
}

/// A version's three numbers, so two are told apart as numbers; none for another form.
fn numbers(version: &str) -> Option<[u64; 3]> {
    let plain = version.split(['-', '+']).next()?;
    let mut parts = plain.split('.').map(|part| part.parse().ok());
    let read = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(read)
}

/// Whether the localixd a server says it runs (`localixd --version`: `localixd 0.19.0`) is at least
/// `ours`: it may have updated itself since the app put its own there, and is never taken back.
pub fn at_least(said: &str, ours: &str) -> bool {
    let runs = said.split_whitespace().find_map(numbers);
    matches!((runs, numbers(ours)), (Some(runs), Some(ours)) if runs >= ours)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::Scratch;

    #[test]
    fn what_each_step_brought_is_kept_beside_what_the_others_did() -> io::Result<()> {
        let scratch = Scratch::new("held")?;
        assert_eq!(read(scratch.path()), Held::default());
        change(scratch.path(), |held| held.node = Some("26.15.1".into()))?;
        change(scratch.path(), |held| held.localixd = Some("0.19.0".into()))?;
        let held = read(scratch.path());
        assert_eq!(held.node.as_deref(), Some("26.15.1"));
        assert_eq!(held.localixd.as_deref(), Some("0.19.0"));
        Ok(())
    }

    #[test]
    fn a_localixd_that_updated_itself_is_never_taken_back() {
        assert!(at_least("localixd 0.19.0", "0.19.0"));
        assert!(at_least("localixd 0.20.1\n", "0.19.0"));
        assert!(!at_least("localixd 0.9.0", "0.19.0"));
        assert!(!at_least("not found", "0.19.0"));
    }
}
