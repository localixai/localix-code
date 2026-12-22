//! How a program is started on Windows: its literal argv made the one command line Windows
//! takes, each argument quoted as the C runtime reads them back; a bare name found on the `PATH`
//! of the environment it is given, by the names a program has (`PATHEXT`); a batch file run as
//! `batch` says (npm's shim by the program it names, any other by the command interpreter); and
//! its environment as the block the system takes. The pseudo console starts the line itself; std
//! and tokio take the program, its arguments and the interpreter's line ([`Launch`]).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use crate::files::PrivateFiles as _;

use super::Windows;

/// What the system starts for an argv: the program, its arguments, and the command
/// interpreter's line where a batch file is run through it, taken as it is (never quoted again).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Launch {
    /// The program's absolute path.
    pub program: String,
    /// Its arguments, each quoted as the C runtime reads it back.
    pub args: Vec<String>,
    /// The interpreter's line after its `/d /s /c`, already quoted for it.
    pub raw: Option<String>,
}

impl Launch {
    /// The one command line the system takes.
    #[must_use]
    pub fn line(&self) -> String {
        let mut words = Vec::with_capacity(self.args.len() + 1);
        words.push(self.program.clone());
        words.extend(self.args.iter().cloned());
        let mut line = command_line(&words);
        if let Some(raw) = &self.raw {
            line.push(' ');
            line.push_str(raw);
        }
        line
    }
}

/// What the system starts for `argv` with the environment `env`: the program found; npm's batch
/// shim as the program it names; any other batch file through the command interpreter. None when
/// the program is nowhere.
#[must_use]
pub fn resolve(argv: &[String], env: &BTreeMap<String, String>) -> Option<Launch> {
    let (program, rest) = argv.split_first()?;
    let found = find(program, env)?;
    let batch = found
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            extension.eq_ignore_ascii_case("cmd") || extension.eq_ignore_ascii_case("bat")
        });
    if !batch {
        let program = found.to_string_lossy().into_owned();
        return Some(Launch {
            program,
            args: rest.to_vec(),
            raw: None,
        });
    }
    if let Some((named, before)) = super::batch::npm_shim(&found) {
        let named = named.to_string_lossy().into_owned();
        let program = find(&named, env)?.to_string_lossy().into_owned();
        let words = before.into_iter().chain(rest.iter().cloned()).collect();
        return Some(Launch {
            program,
            args: words,
            raw: None,
        });
    }
    let interpreter = env.get("COMSPEC").cloned().unwrap_or_else(|| {
        let root = env.get("SYSTEMROOT").map_or(r"C:\Windows", String::as_str);
        format!(r"{root}\System32\cmd.exe")
    });
    let file = found.to_string_lossy();
    let raw = super::batch::interpreter_line(&file, rest)?;
    Some(Launch {
        program: interpreter,
        args: ["/d", "/s", "/c"].map(str::to_owned).to_vec(),
        raw: Some(raw),
    })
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
        quoted(arg, &mut line);
    }
    line
}

/// `arg` in quotes at the end of `line`, as the C runtime reads an argument back: a quote in it
/// escaped, the backslashes before a quote and at the end doubled.
pub(super) fn quoted(arg: &str, line: &mut String) {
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
