//! A new localixd on trial in a server: put in place with the old one kept beside it
//! (`usr/local/bin/localixd.prev`) and `trial.json` in the server's folder saying from which
//! version to which. The next start decides: listening, the new one is kept and recorded in
//! `versions.json`; not, the old one is put back and the new version is recorded as taken back,
//! with why, so the updater does not try it again on its own. A start that a person stopped decides
//! nothing.

use std::fs;
use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::held::{self, Refused};
use super::inside::Inside;
use super::servers::write_whole;

/// The file in a server's folder while a new localixd is on trial.
const FILE: &str = "trial.json";

/// localixd's place in a server's system, and where the old one waits.
const PROGRAM: &str = "usr/local/bin/localixd";
const KEPT: &str = "usr/local/bin/localixd.prev";

/// Where a new localixd is unpacked and checked, before its trial.
pub const NEW: &str = "usr/local/bin/localixd.new";

/// The same localixd as a new file, on its way to its place.
const NUDGE: &str = "usr/local/bin/localixd.nudge";

/// A new localixd on trial.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Trial {
    /// The version it replaced, when known.
    pub from: Option<String>,
    /// Its version.
    pub to: String,
}

/// The trial in the server's folder `dir`, if one waits for a start.
pub fn read(dir: &Path) -> Option<Trial> {
    let text = fs::read_to_string(dir.join(FILE)).ok()?;
    serde_json::from_str(&text).ok()
}

/// Puts the checked program at [`NEW`] in place of the localixd in the system at `root`, keeping
/// the old one beside it, and records the trial in `dir`.
pub fn begin(root: &Path, dir: &Path, trial: &Trial) -> io::Result<()> {
    let system = Inside::open(root)?;
    if read(dir).is_none() {
        system.copy(PROGRAM, KEPT)?;
    }
    system.rename(NEW, PROGRAM)?;
    let text = serde_json::to_vec(trial).map_err(io::Error::other)?;
    write_whole(&dir.join(FILE), &text, false)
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
    Inside::open(root)?.rename(KEPT, PROGRAM)?;
    held::change(dir, |held| {
        held.localixd.clone_from(&trial.from);
        held.refused = Some(Refused {
            version: trial.to.clone(),
            why: why.to_owned(),
        });
    })?;
    fs::remove_file(dir.join(FILE))
}

/// What came of a start with a localixd on trial.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Settled {
    /// It listened and is kept.
    Kept,
    /// It did not start: the old one is back in its place.
    Back,
    /// The start was asked to end, which says nothing of it: the next start tries it again.
    Waits,
}

/// Decides the trial by how its start `went`; `halted` says whether the start was asked to end.
pub fn settle(
    root: &Path,
    dir: &Path,
    trial: &Trial,
    went: &io::Result<()>,
    halted: bool,
) -> io::Result<Settled> {
    match went {
        Ok(()) => keep(dir, trial).map(|()| Settled::Kept),
        Err(_) if halted => Ok(Settled::Waits),
        Err(error) => {
            let why = format!("localixd {} did not start: {error}", trial.to);
            back(root, dir, trial, &why).map(|()| Settled::Back)
        }
    }
}

/// Makes the localixd at `root` a new file with the same bytes, so a running `serve`, which
/// follows its own program, retires once no turn is in flight.
pub fn nudge(root: &Path) -> io::Result<()> {
    let system = Inside::open(root)?;
    system.copy(PROGRAM, NUDGE)?;
    system.rename(NUDGE, PROGRAM)
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::local::scratch::Scratch;

    fn program(root: &Path) -> PathBuf {
        root.join(PROGRAM)
    }

    fn server(scratch: &Scratch) -> io::Result<(PathBuf, PathBuf, PathBuf)> {
        let dir = scratch.path().join("s");
        let root = dir.join("r");
        fs::create_dir_all(root.join("usr/local/bin"))?;
        fs::write(program(&root), b"old")?;
        held::change(&dir, |held| held.localixd = Some("0.5.1".to_owned()))?;
        let new = root.join(NEW);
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
        let (dir, root, _) = server(&scratch)?;
        begin(&root, &dir, &trial())?;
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
        let (dir, root, _) = server(&scratch)?;
        begin(&root, &dir, &trial())?;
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
    fn a_start_a_person_stopped_leaves_the_trial_for_the_next() -> io::Result<()> {
        let scratch = Scratch::new("trial-stopped")?;
        let (dir, root, _) = server(&scratch)?;
        begin(&root, &dir, &trial())?;
        let signal = || Err(io::Error::other("signal"));
        let stopped = settle(&root, &dir, &trial(), &signal(), true)?;
        assert_eq!(stopped, Settled::Waits);
        assert_eq!(fs::read(program(&root))?, b"new", "it is not taken back");
        assert_eq!(read(&dir), Some(trial()));
        assert_eq!(held::read(&dir).refused, None);
        let failed = settle(&root, &dir, &trial(), &signal(), false)?;
        assert_eq!(failed, Settled::Back);
        assert_eq!(fs::read(program(&root))?, b"old");
        let why = held::read(&dir).refused.map(|refused| refused.why);
        assert_eq!(why.as_deref(), Some("localixd 0.6.0 did not start: signal"));
        fs::write(root.join(NEW), b"new")?;
        begin(&root, &dir, &trial())?;
        let kept = settle(&root, &dir, &trial(), &Ok(()), false)?;
        assert_eq!(kept, Settled::Kept);
        Ok(())
    }

    #[test]
    fn a_second_try_keeps_the_first_old_one_and_a_kept_try_clears_the_refusal() -> io::Result<()> {
        let scratch = Scratch::new("trial-again")?;
        let (dir, root, new) = server(&scratch)?;
        begin(&root, &dir, &trial())?;
        fs::write(&new, b"newer")?;
        begin(&root, &dir, &trial())?;
        assert_eq!(
            fs::read(root.join(KEPT))?,
            b"old",
            "the one that ran is what goes back"
        );
        back(&root, &dir, &trial(), "no")?;
        fs::write(&new, b"new")?;
        begin(&root, &dir, &trial())?;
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

    /// A server's own programs may put a link where the app's fixed names stand; what it points at
    /// is the phone's, never the server's.
    #[test]
    fn a_localixd_that_is_a_link_is_never_copied() -> io::Result<()> {
        let scratch = Scratch::new("trial-link")?;
        let (dir, root, _) = server(&scratch)?;
        let kept = scratch.path().join("apps-own");
        fs::write(&kept, b"the app's own")?;
        fs::remove_file(program(&root))?;
        std::os::unix::fs::symlink(&kept, program(&root))?;

        assert!(nudge(&root).is_err(), "a nudge follows no link");
        assert!(
            begin(&root, &dir, &trial()).is_err(),
            "a trial follows no link"
        );
        std::os::unix::fs::symlink(&kept, root.join(KEPT))?;
        assert!(
            back(&root, &dir, &trial(), "no").is_err(),
            "nor does taking one back"
        );
        for entry in fs::read_dir(root.join("usr/local/bin"))? {
            let entry = entry?;
            if entry.file_type()?.is_file() {
                assert_ne!(fs::read(entry.path())?, b"the app's own", "{entry:?}");
            }
        }
        Ok(())
    }
}
