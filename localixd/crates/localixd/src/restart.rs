//! `_ai.localix/daemon/restart` at the shell's edge: whether this daemon can run its program again
//! in its own process (only `serve`, on a system that can, R6: `localixd_process::REPLACES_SELF`),
//! and, once the core has ended for a restart and everything `serve` holds is let go (its socket's
//! file removed, its clients flushed, its link stopped, the runtime shut down), the program file it
//! was started from run again with the same arguments and environment. The process keeps its id;
//! the new program claims the socket as any `serve` does.

use std::ffi::OsString;
use std::path::PathBuf;
use std::process::ExitCode;

use localixd_core::Restart;

/// How a run of the daemon ended.
#[derive(Debug)]
pub enum Ending {
    /// For good.
    Done,
    /// To run the program at this file again in place.
    Again(PathBuf),
}

/// Whether a daemon that `serves` (listens on its socket) can restart, and the file it would run
/// again; `program` is that file as the system said it.
#[must_use]
pub fn plan(serves: bool, program: Option<&PathBuf>) -> Restart {
    if !serves {
        return Restart::default();
    }
    if !localixd_process::REPLACES_SELF {
        return Restart::Refused(
            "this system cannot run a program again in its own process: stop and start `localixd serve`",
        );
    }
    if program.is_none() {
        return Restart::Refused("the daemon's program file is unknown");
    }
    Restart::Replaces
}

/// How the run ends: again when the core ended for a restart and a program file is known.
#[must_use]
pub fn ending(restarting: bool, program: Option<PathBuf>) -> Ending {
    match program {
        Some(program) if restarting => Ending::Again(program),
        _ => Ending::Done,
    }
}

/// Runs `program` again in this process with the arguments this one was given; returns only
/// when that failed, with the exit code saying so (the error said on stderr).
pub fn again(program: &std::path::Path) -> ExitCode {
    let args: Vec<OsString> = std::env::args_os().skip(1).collect();
    let error = localixd_process::replace_self(program.as_os_str(), &args);
    let said = std::io::Write::write_fmt(
        &mut std::io::stderr(),
        format_args!("localixd: restarting {}: {error}\n", program.display()),
    );
    drop(said);
    ExitCode::from(1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_serve_restarts_and_only_with_its_program_known() {
        let program = PathBuf::from("/x/localixd");
        assert_eq!(plan(false, Some(&program)), Restart::default());
        if localixd_process::REPLACES_SELF {
            assert_eq!(plan(true, Some(&program)), Restart::Replaces);
            assert!(matches!(plan(true, None), Restart::Refused(_)));
        } else {
            assert!(matches!(plan(true, Some(&program)), Restart::Refused(_)));
        }
        assert!(matches!(
            ending(true, Some(program.clone())),
            Ending::Again(_)
        ));
        assert!(matches!(ending(false, Some(program)), Ending::Done));
        assert!(matches!(ending(true, None), Ending::Done));
    }
}
