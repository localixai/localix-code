//! A new localixd on trial in a server: put in place with the old one kept beside it
//! (`usr/local/bin/localixd.prev`) and `trial.json` in the server's folder saying from which
//! version to which. The next start decides: listening, the new one is kept and recorded in
//! `versions.json`; not, the old one is put back and the new version is recorded as taken back,
//! with why, so the updater does not try it again on its own.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::held::{self, Refused};

/// The file in a server's folder while a new localixd is on trial.
const FILE: &str = "trial.json";

/// localixd's place in a server's system, and where the old one waits.
const PROGRAM: &str = "usr/local/bin/localixd";
const KEPT: &str = "usr/local/bin/localixd.prev";

/// A new localixd on trial.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Trial {
    /// The version it replaced, when known.
    pub from: Option<String>,
    /// Its version.
    pub to: String,
}

fn program(root: &Path) -> PathBuf {
    root.join(PROGRAM)
}

/// The trial in the server's folder `dir`, if one waits for a start.
pub fn read(dir: &Path) -> Option<Trial> {
    let text = fs::read_to_string(dir.join(FILE)).ok()?;
    serde_json::from_str(&text).ok()
}

/// Puts `new` (a checked program) in place of the localixd in the system at `root`, keeping the
/// old one beside it, and records the trial in `dir`.
pub fn begin(root: &Path, dir: &Path, new: &Path, trial: &Trial) -> io::Result<()> {
    let program = program(root);
    if read(dir).is_none() {
        fs::copy(&program, root.join(KEPT))?;
    }
    fs::rename(new, &program)?;
    let text = serde_json::to_vec(trial).map_err(io::Error::other)?;
    let aside = dir.join(format!("{FILE}.part"));
    fs::write(&aside, text)?;
    fs::rename(aside, dir.join(FILE))
}

/// The new localixd listened: it is kept.
pub fn keep(dir: &Path, trial: &Trial) -> io::Result<()> {
    held::change(dir, |held| {
        held.localixd = Some(trial.to.clone());
        if held.refused.as_ref().is_some_and(|r| r.version == trial.to) {
            held.refused = None;
        }
    })?;
    fs::remove_file(dir.join(FILE))
}

/// The new localixd did not start: the old one is put back and the new one recorded as taken
/// back with `why`.
pub fn back(root: &Path, dir: &Path, trial: &Trial, why: &str) -> io::Result<()> {
    fs::rename(root.join(KEPT), program(root))?;
    held::change(dir, |held| {
        held.localixd.clone_from(&trial.from);
        held.refused = Some(Refused {
            version: trial.to.clone(),
            why: why.to_owned(),
        });
    })?;
    fs::remove_file(dir.join(FILE))
}

/// Makes the localixd at `root` a new file with the same bytes, so a running `serve`, which
/// follows its own program, retires once no turn is in flight.
pub fn nudge(root: &Path) -> io::Result<()> {
    let program = program(root);
    let aside = program.with_extension("nudge");
    fs::copy(&program, &aside)?;
    fs::rename(aside, program)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::local::scratch::Scratch;

    fn server(scratch: &Scratch) -> io::Result<(PathBuf, PathBuf, PathBuf)> {
        let dir = scratch.path().join("s");
        let root = dir.join("r");
        fs::create_dir_all(root.join("usr/local/bin"))?;
        fs::write(program(&root), b"old")?;
        held::change(&dir, |held| held.localixd = Some("0.5.1".to_owned()))?;
        let new = dir.join("localixd.new");
        fs::write(&new, b"new")?;
        Ok((dir, root, new))
    }

    fn trial() -> Trial {
        Trial {
            from: Some("0.5.1".to_owned()),
            to: "0.6.0".to_owned(),
        }
    }

    #[test]
    fn a_new_localixd_that_starts_is_kept_and_recorded() -> io::Result<()> {
        let scratch = Scratch::new("trial-keep")?;
        let (dir, root, new) = server(&scratch)?;
        begin(&root, &dir, &new, &trial())?;
        assert_eq!(fs::read(program(&root))?, b"new");
        assert_eq!(fs::read(root.join(KEPT))?, b"old");
        assert_eq!(read(&dir), Some(trial()));
        assert_eq!(
            held::read(&dir).localixd.as_deref(),
            Some("0.5.1"),
            "not before it starts"
        );
        keep(&dir, &trial())?;
        assert_eq!(read(&dir), None);
        assert_eq!(held::read(&dir).localixd.as_deref(), Some("0.6.0"));
        Ok(())
    }

    #[test]
    fn a_new_localixd_that_does_not_start_is_taken_back_with_why() -> io::Result<()> {
        let scratch = Scratch::new("trial-back")?;
        let (dir, root, new) = server(&scratch)?;
        begin(&root, &dir, &new, &trial())?;
        back(&root, &dir, &trial(), "did not listen in 45 seconds")?;
        assert_eq!(fs::read(program(&root))?, b"old");
        assert_eq!(read(&dir), None);
        let held = held::read(&dir);
        assert_eq!(held.localixd.as_deref(), Some("0.5.1"));
        let refused = held.refused.map(|r| (r.version, r.why));
        assert_eq!(
            refused,
            Some((
                "0.6.0".to_owned(),
                "did not listen in 45 seconds".to_owned()
            ))
        );
        Ok(())
    }

    #[test]
    fn a_second_try_keeps_the_first_old_one_and_a_kept_try_clears_the_refusal() -> io::Result<()> {
        let scratch = Scratch::new("trial-again")?;
        let (dir, root, new) = server(&scratch)?;
        begin(&root, &dir, &new, &trial())?;
        fs::write(&new, b"newer")?;
        begin(&root, &dir, &new, &trial())?;
        assert_eq!(
            fs::read(root.join(KEPT))?,
            b"old",
            "the one that ran is what goes back"
        );
        back(&root, &dir, &trial(), "no")?;
        fs::write(&new, b"new")?;
        begin(&root, &dir, &new, &trial())?;
        keep(&dir, &trial())?;
        assert_eq!(held::read(&dir).refused, None);
        Ok(())
    }

    #[test]
    fn a_nudge_makes_a_new_file_with_the_same_bytes() -> io::Result<()> {
        use std::os::unix::fs::MetadataExt as _;
        let scratch = Scratch::new("trial-nudge")?;
        let (_, root, _) = server(&scratch)?;
        let before = fs::metadata(program(&root))?.ino();
        nudge(&root)?;
        assert_ne!(fs::metadata(program(&root))?.ino(), before);
        assert_eq!(fs::read(program(&root))?, b"old");
        Ok(())
    }
}
