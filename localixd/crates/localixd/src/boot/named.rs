//! A harness's command as a client is told it: the shell's word, since only the shell knows the
//! extensions its system runs a program by (`localixd_os::PrivateFiles::program_extensions`).

use localixd_os::{Native, PrivateFiles as _};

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
