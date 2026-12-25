//! What the relay is made to tell of an account's trust log, by its name in a command
//! (`{"lie":"rollback:<n>"|"fork"|"swallow_done"|"keep_removed"|"none"}`).

use localixd_conformance::{Failure, Lie};

/// A lie by its name in a command.
pub(crate) fn lie_of(text: &str) -> Result<Option<Lie>, Failure> {
    match text.split_once(':') {
        Some(("rollback", keep)) => keep
            .parse()
            .map(|keep| Some(Lie::Rollback(keep)))
            .map_err(|error| Failure(format!("rollback:{keep}: {error}"))),
        _ => match text {
            "fork" => Ok(Some(Lie::Fork)),
            "swallow_done" => Ok(Some(Lie::SwallowDone)),
            "keep_removed" => Ok(Some(Lie::KeepRemoved)),
            "none" => Ok(None),
            other => Err(Failure(format!("no lie {other}"))),
        },
    }
}
