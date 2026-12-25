//! `_ai.localix/daemon/restart` at the shell's edge: whether this daemon can run its program again
//! in its own process (only `serve`, on a system that can, R6: `localixd_process::REPLACES_SELF`),
//! and, once the core has ended for a restart and everything `serve` holds is let go (its socket's
//! file removed, its clients flushed, its link stopped, the runtime shut down), the program file it
//! was started from run again with the same arguments and environment. The process keeps its id;
//! the new program claims the socket as any `serve` does.
//!
//! A `serve` whose program was replaced goes the same way when nobody here would start the next
//! one: the devices that reach it from elsewhere start nothing, and `serve --detach` was asked for
//! a daemon that stays. One an editor's `acp` started ends, as the next `acp` starts another.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use localixd_core::{Core, Restart};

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

/// How the run of `core` ends: again, when a program file is known, for a restart that was asked,
/// and for a program replaced when the daemon `stays`: it is to be there with no client of this
/// machine to start it, as `serve --detach` started it or remote access is on.
#[must_use]
pub fn ending(core: &Core, stays: bool, program: Option<PathBuf>) -> Ending {
    let replaced = stays && localixd_process::REPLACES_SELF && core.retired();
    match program {
        Some(program) if core.restarting() || replaced => Ending::Again(program),
        _ => Ending::Done,
    }
}

/// Runs `program` again in this process with the arguments this one was given; returns only
/// when that failed, with the exit code saying so (the error said on stderr).
pub fn again(program: &Path) -> ExitCode {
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
    use localixd_contracts::time::Now;
    use localixd_core::Input;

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
    }

    /// A core with nothing open that heard `inputs`.
    fn ended_by(inputs: Vec<Input>) -> Core {
        let mut core = Core::new(localixd_testkit::boot(1)).with_restart(Restart::Replaces);
        for input in inputs {
            core.on(Now::default(), input).for_each(drop);
        }
        core
    }

    #[test]
    fn a_replaced_program_runs_again_only_in_a_daemon_that_stays() {
        let program = || Some(PathBuf::from("/x/localixd"));
        let again =
            |core: &Core, stays, program| matches!(ending(core, stays, program), Ending::Again(_));
        let replaced = ended_by(vec![Input::Retire]);
        let runs = localixd_process::REPLACES_SELF;
        assert_eq!(again(&replaced, true, program()), runs);
        assert!(
            !again(&replaced, false, program()),
            "the next acp starts one"
        );
        assert!(!again(&replaced, true, None));
        let stopped = ended_by(vec![Input::Shutdown]);
        assert!(!again(&stopped, true, program()), "a stop is for good");
    }
}
