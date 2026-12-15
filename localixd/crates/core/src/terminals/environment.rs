//! What a terminal's program is given beyond its argv (S3): the variables a client named for a
//! `shell` source, checked; the terminal's own on top of every source's environment, as a
//! terminal sets them (its type and colours, its name, a locale where the system needs one);
//! and the text a client restores into a new terminal's screen, shown faint until the program
//! writes.

use std::collections::BTreeMap;

use localixd_contracts::ext::terminals::{ENV_MOST, ENV_VARS, RESTORE_MOST, TerminalEnvVar};

use localixd_vt::{PROGRAM, TERM, VERSION};

/// Variables that would make a program take this terminal for a pipe's or for the terminal of
/// whoever started the daemon: a PTY shows colour unless the program's own shell says not.
const NOT_KEPT: [&str; 3] = ["NO_COLOR", "FORCE_COLOR", "CLICOLOR_FORCE"];

/// Variables that name a locale: one of them given, none is added.
const LOCALE: [&str; 3] = ["LC_ALL", "LC_CTYPE", "LANG"];

/// The variables a client gave, as the program's whole environment; or why they cannot be:
/// more than [`ENV_VARS`], more than [`ENV_MOST`] bytes in all, a name that is empty or holds
/// `=` or NUL, a value that holds NUL. A name given twice takes its last value.
pub(super) fn given(vars: &[TerminalEnvVar]) -> Result<BTreeMap<String, String>, String> {
    if vars.len() > ENV_VARS {
        return Err(format!("at most {ENV_VARS} variables"));
    }
    let bytes = (vars.iter()).fold(0usize, |all, var| {
        all.saturating_add(var.name.len())
            .saturating_add(var.value.len())
    });
    if bytes > ENV_MOST {
        return Err(format!("at most {ENV_MOST} bytes of variables in all"));
    }
    let named = |name: &str| !name.is_empty() && !name.contains(['=', '\0']);
    if let Some(var) = vars.iter().find(|var| !named(&var.name)) {
        let name = var.name.escape_debug();
        return Err(format!("{name:?} is not a variable's name"));
    }
    if let Some(var) = vars.iter().find(|var| var.value.contains('\0')) {
        return Err(format!("the value of {} holds NUL", var.name));
    }
    Ok((vars.iter())
        .map(|var| (var.name.clone(), var.value.clone()))
        .collect())
}

/// The terminal's own variables, set over `env` whatever its source: its type, full colour,
/// its name and version, and `locale` as `LANG` when `env` names no locale (a system that sets
/// none for a program started outside a session, R6).
pub(super) fn terminal_own(env: &mut BTreeMap<String, String>, locale: Option<&str>) {
    for name in NOT_KEPT {
        env.remove(name);
    }
    let own = [
        ("TERM", TERM),
        ("COLORTERM", "truecolor"),
        ("CLICOLOR", "1"),
        ("TERM_PROGRAM", PROGRAM),
        ("TERM_PROGRAM_VERSION", VERSION),
    ];
    env.extend(own.map(|(name, value)| (name.to_owned(), value.to_owned())));
    if let Some(locale) = locale
        && !LOCALE.iter().any(|name| env.contains_key(*name))
    {
        env.insert("LANG".to_owned(), locale.to_owned());
    }
}

/// `restore` as the screen is fed it: its lines faint, each ended by a new line, its control
/// characters left out (it is text to show, never a sequence the screen acts on); or why it
/// cannot be: more than [`RESTORE_MOST`] bytes.
pub(super) fn restored(restore: &str) -> Result<Vec<u8>, String> {
    if restore.len() > RESTORE_MOST {
        return Err(format!("at most {RESTORE_MOST} bytes to restore"));
    }
    let lines: Vec<String> = (restore.lines())
        .map(|line| {
            line.chars()
                .filter(|ch| *ch == '\t' || !ch.is_control())
                .collect()
        })
        .collect();
    Ok(format!("\x1b[2m{}\x1b[0m\r\n", lines.join("\r\n")).into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn var(name: &str, value: &str) -> TerminalEnvVar {
        TerminalEnvVar {
            name: name.to_owned(),
            value: value.to_owned(),
        }
    }

    #[test]
    fn variables_given_are_the_whole_environment_when_they_are_names() {
        let env = given(&[var("PATH", "/bin"), var("A", "1"), var("A", "2")]).unwrap();
        assert_eq!(env.get("A").map(String::as_str), Some("2"));
        assert_eq!(env.len(), 2);
        for bad in ["", "A=B", "A\0"] {
            assert!(given(&[var(bad, "x")]).is_err(), "{bad:?}");
        }
        assert!(given(&[var("A", "x\0y")]).is_err());
        let many: Vec<_> = (0..=ENV_VARS).map(|n| var(&format!("V{n}"), "")).collect();
        assert!(given(&many).is_err());
        assert!(given(&[var("BIG", &"x".repeat(ENV_MOST))]).is_err());
    }

    #[test]
    fn the_terminal_sets_its_own_over_what_it_is_given() {
        let mut env = BTreeMap::from([
            ("NO_COLOR".to_owned(), "1".to_owned()),
            ("TERM".to_owned(), "dumb".to_owned()),
        ]);
        terminal_own(&mut env, Some("en_US.UTF-8"));
        assert!(!env.contains_key("NO_COLOR"));
        assert_eq!(env.get("TERM").map(String::as_str), Some(TERM));
        assert_eq!(env.get("TERM_PROGRAM").map(String::as_str), Some(PROGRAM));
        assert_eq!(env.get("LANG").map(String::as_str), Some("en_US.UTF-8"));
        let mut named = BTreeMap::from([("LC_CTYPE".to_owned(), "C".to_owned())]);
        terminal_own(&mut named, Some("en_US.UTF-8"));
        assert!(!named.contains_key("LANG"), "a locale named is kept");
        let mut none = BTreeMap::new();
        terminal_own(&mut none, None);
        assert!(!none.contains_key("LANG"));
    }

    #[test]
    fn what_is_restored_is_faint_text_alone() {
        let fed = restored("one\r\ntwo\x1b]52;c;eA==\x07\n").unwrap();
        assert_eq!(fed, b"\x1b[2mone\r\ntwo]52;c;eA==\x1b[0m\r\n");
        assert!(restored(&"x".repeat(RESTORE_MOST + 1)).is_err());
    }
}
