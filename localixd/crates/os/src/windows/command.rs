//! A program started by the system's own call rather than std's (a program in a pseudo console
//! needs what std cannot pass): its literal argv made the one command line Windows takes, each
//! argument quoted as the C runtime reads them back; a bare name found on the `PATH` of the
//! environment it is given, by the names a program has; a batch file run by the command
//! interpreter, as only it runs one; and its environment as the block the system takes.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::files::PrivateFiles as _;

use super::Windows;

/// The argv the system starts for `argv` with the environment `env`: the program found, and a
/// batch file given to the command interpreter. None when the program is nowhere.
#[must_use]
pub fn resolve(argv: &[String], env: &BTreeMap<String, String>) -> Option<Vec<String>> {
    let (program, rest) = argv.split_first()?;
    let found = find(program, env)?;
    let batch = found
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            extension.eq_ignore_ascii_case("cmd") || extension.eq_ignore_ascii_case("bat")
        });
    let found = found.to_string_lossy().into_owned();
    if !batch {
        return Some(std::iter::once(found).chain(rest.iter().cloned()).collect());
    }
    let interpreter = env.get("COMSPEC").cloned().unwrap_or_else(|| {
        let root = env.get("SYSTEMROOT").map_or(r"C:\Windows", String::as_str);
        format!(r"{root}\System32\cmd.exe")
    });
    let line = command_line(
        &std::iter::once(found)
            .chain(rest.iter().cloned())
            .collect::<Vec<_>>(),
    );
    Some(vec![
        interpreter,
        "/d".to_owned(),
        "/s".to_owned(),
        "/c".to_owned(),
        format!("\"{line}\""),
    ])
}

/// Where `program` is: a path as it is (with a program's extension added when it has none and
/// is not there), a bare name in the folders of `env`'s `PATH`, in order.
fn find(program: &str, env: &BTreeMap<String, String>) -> Option<PathBuf> {
    let names = Windows::program_files(program);
    if program.contains(std::path::is_separator) {
        let path = Path::new(program);
        if path.is_file() {
            return Some(path.to_owned());
        }
        let folder = path.parent()?;
        return names
            .iter()
            .filter_map(|name| Path::new(name).file_name())
            .map(|name| folder.join(name))
            .find(|candidate| candidate.is_file());
    }
    let path = env.get("PATH")?;
    std::env::split_paths(path)
        .filter(|folder| folder.is_absolute())
        .flat_map(|folder| names.iter().map(move |name| folder.join(name)))
        .find(|candidate| candidate.is_file())
}

/// `argv` as one command line: each argument as it is when it needs no quotes, else in quotes,
/// a quote inside escaped and the backslashes before a quote doubled, as the C runtime reads it.
#[must_use]
pub fn command_line(argv: &[String]) -> String {
    let mut line = String::with_capacity(argv.iter().map(String::len).sum::<usize>() + 16);
    for (index, arg) in argv.iter().enumerate() {
        if index > 0 {
            line.push(' ');
        }
        let plain = !arg.is_empty() && !arg.contains([' ', '\t', '\n', '\u{b}', '"']);
        if plain {
            line.push_str(arg);
            continue;
        }
        line.push('"');
        let mut backslashes = 0_usize;
        for c in arg.chars() {
            match c {
                '\\' => backslashes += 1,
                '"' => {
                    line.extend(std::iter::repeat_n('\\', backslashes * 2 + 1));
                    line.push('"');
                    backslashes = 0;
                }
                other => {
                    line.extend(std::iter::repeat_n('\\', backslashes));
                    line.push(other);
                    backslashes = 0;
                }
            }
        }
        line.extend(std::iter::repeat_n('\\', backslashes * 2));
        line.push('"');
    }
    line
}

/// `env` as the block the system takes: `NAME=value` each ended by a nul, sorted by name in any
/// case, the whole ended by a second nul.
#[must_use]
pub fn environment_block(env: &BTreeMap<String, String>) -> Vec<u16> {
    let mut pairs: Vec<(&String, &String)> = env.iter().collect();
    pairs.sort_by_key(|(name, _)| name.to_uppercase());
    let mut block: Vec<u16> = Vec::with_capacity(4096);
    for (name, value) in pairs {
        block.extend(name.encode_utf16());
        block.push(u16::from(b'='));
        block.extend(value.encode_utf16());
        block.push(0);
    }
    if block.is_empty() {
        block.push(0);
    }
    block.push(0);
    block
}

#[cfg(test)]
mod tests {
    use super::command_line;

    fn line(argv: &[&str]) -> String {
        command_line(&argv.iter().map(|arg| (*arg).to_owned()).collect::<Vec<_>>())
    }

    #[test]
    fn an_argument_is_quoted_only_when_it_must_be() {
        assert_eq!(line(&["a", "b c", ""]), r#"a "b c" """#);
        assert_eq!(line(&[r"C:\dir\x.exe", "plain"]), r"C:\dir\x.exe plain");
        assert_eq!(line(&[r#"say "hi""#]), r#""say \"hi\"""#);
        assert_eq!(line(&[r"ends in \ "]), r#""ends in \ ""#);
        assert_eq!(line(&[r"dir with space\"]), r#""dir with space\\""#);
    }
}
