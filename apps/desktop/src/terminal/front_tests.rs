//! Tests of `front`: a program known by its name or its script's.

use super::*;

fn args(line: &str) -> Vec<String> {
    line.split(' ').map(str::to_string).collect()
}

#[test]
fn a_program_is_known_by_the_name_it_was_started_as() {
    assert_eq!(named(&args("claude --resume")).as_deref(), Some("claude"));
    assert_eq!(
        named(&args("/usr/local/bin/codex")).as_deref(),
        Some("codex")
    );
    // A login shell's dash is no part of its name.
    assert_eq!(named(&args("-zsh")).as_deref(), Some("zsh"));
}

#[test]
fn a_script_is_known_by_the_script_not_its_runtime() {
    let line = args("node --no-warnings /opt/homebrew/bin/claude -p hi");
    assert_eq!(named(&line).as_deref(), Some("claude"));
    assert_eq!(named(&args("node")).as_deref(), Some("node"));
    assert_eq!(named(&[]), None);
}

#[test]
fn a_scripts_command_line_starts_at_the_script() {
    let line = args("node --no-warnings /opt/homebrew/bin/claude --model opus");
    assert_eq!(
        from_script(line),
        args("/opt/homebrew/bin/claude --model opus")
    );
    assert_eq!(from_script(args("codex resume x")), args("codex resume x"));
}
