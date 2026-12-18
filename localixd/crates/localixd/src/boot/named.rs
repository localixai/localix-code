//! A harness's command as a client is told it: the shell's word, since only the shell knows the
//! extensions its system runs a program by (`localixd_os::PrivateFiles::program_extensions`).

use std::collections::BTreeMap;
use std::path::PathBuf;

use localixd_config::resolve::{CheckedCommand, HarnessState, ResolvedHarness};
use localixd_os::{Native, PrivateFiles as _};

/// Verifies that every harness resolved as runnable actually has its executable (`argv[0]`) on
/// `env`'s `PATH` (or at its absolute path); one whose executable cannot be found is marked
/// [`HarnessState::Missing`] naming the missing command, so a missing runtime (such as `node`)
/// surfaces explicitly in the harness state instead of failing silently at spawn (LXD-047).
pub(super) fn verify_executables(
    resolved: &mut [ResolvedHarness],
    found: &BTreeMap<String, String>,
    env: &BTreeMap<String, String>,
) {
    let cwd = std::env::current_dir().unwrap_or_else(|_unknown| PathBuf::from("/"));
    let path = env.get("PATH").map(String::as_str);
    for harness in resolved {
        if !matches!(
            harness.state,
            HarnessState::Ready | HarnessState::Outdated { .. }
        ) {
            continue;
        }
        let Some(program) = harness
            .argv
            .args()
            .first()
            .map(localixd_harness::definition::Arg::as_str)
        else {
            continue;
        };
        if found.contains_key(program)
            || localixd_fs::command::find_command(program, path, &cwd).is_some()
        {
            continue;
        }
        harness.state = HarnessState::Missing {
            command: program.to_owned(),
        };
        if harness
            .checked
            .as_ref()
            .is_none_or(|checked| checked.command != program)
        {
            harness.checked = Some(CheckedCommand {
                command: program.to_owned(),
                found: None,
                tested: None,
                install: None,
                upgrade: None,
                url: None,
            });
        }
    }
}

/// `command` as a client is told it (`localixd_core::Checked::name`): its name after its last
/// folder in either system's form, without an extension this system runs a program by
/// (`PrivateFiles::program_extensions`: `agent.cmd` is `agent` on Windows; none on Unix).
pub(super) fn command_name(command: &str) -> String {
    let name = command.rsplit(['/', '\\']).next().unwrap_or(command);
    let programs = Native::program_extensions();
    match name.rsplit_once('.') {
        Some((stem, extension))
            if !stem.is_empty()
                && programs
                    .iter()
                    .any(|program| program.eq_ignore_ascii_case(extension)) =>
        {
            stem.to_owned()
        }
        _ => name.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_command_is_told_by_its_name_never_its_folders_or_the_extension_it_runs_by() {
        assert_eq!(command_name("/home/me/.local/bin/agent"), "agent");
        assert_eq!(command_name("agent"), "agent");
        assert_eq!(command_name("agent.js"), "agent.js");
        for program in Native::program_extensions() {
            let path = format!(
                r"C:\Users\me\AppData\Roaming\npm\agent.{}",
                program.to_uppercase()
            );
            assert_eq!(command_name(&path), "agent", "{path}");
        }
    }
}
