//! A batch file run as safely as Windows allows. npm's own shim (`cmd-shim`, what `npm install
//! -g` puts on `PATH` for every command) is read and its program run directly: Node.js and the
//! script the shim names, or the program it names, with the arguments as they are and no command
//! interpreter between. Any other batch file is given to the command interpreter, each argument
//! quoted as the C runtime reads it back and every character the interpreter would read as its
//! own (`&`, `|`, `%`, `^`…) escaped with `^`, so an argument is never a command.

use std::path::{Path, PathBuf};

/// A shim larger than this is a program of its own, not npm's few lines.
const SHIM_MAX_BYTES: u64 = 8 * 1024;

/// How npm's shim names its own folder: `%dp0%` (set from `%~dp0`), or `%~dp0` itself.
const FOLDERS: [&str; 2] = ["%dp0%\\", "%~dp0\\"];

/// What npm's shim at `shim` runs: the program and the arguments before the caller's, read from
/// the line that passes them on (`%*`): `node` (the `node.exe` beside the shim when there is one,
/// else `node` found by the caller) and the script, or the program it names alone. None for a
/// batch file that is not npm's shim, or whose target is not there.
#[must_use]
pub fn npm_shim(shim: &Path) -> Option<(PathBuf, Vec<String>)> {
    let size = std::fs::metadata(shim).ok()?.len();
    if size > SHIM_MAX_BYTES {
        return None;
    }
    let text = std::fs::read_to_string(shim).ok()?;
    let folder = shim.parent()?;
    let line = text
        .lines()
        .rev()
        .find(|line| line.trim_end().ends_with("%*"))?;
    let before = line.trim_end().strip_suffix("%*")?.trim_end();
    let (head, target) = before.strip_suffix('"')?.rsplit_once('"')?;
    let target = FOLDERS
        .iter()
        .find_map(|named| target.strip_prefix(named))
        .map(|rest| folder.join(rest.trim_start_matches('\\')))?;
    if !target.is_file() {
        return None;
    }
    let head = head.trim_end();
    let by_node = [
        "\"%_prog%\"",
        "node",
        "\"%~dp0\\node.exe\"",
        "\"%dp0%\\node.exe\"",
    ]
    .iter()
    .any(|program| head.ends_with(program));
    if !by_node {
        // The program alone, as `@"%~dp0\…\agent.exe" %*` runs it.
        let alone = head.trim_start_matches('@').trim().is_empty()
            || head.ends_with('&')
            || head.ends_with(')');
        return alone.then(|| (target, Vec::new()));
    }
    let node = folder.join("node.exe");
    let node = if node.is_file() {
        node
    } else {
        PathBuf::from("node")
    };
    Some((node, vec![target.to_string_lossy().into_owned()]))
}

/// What the command interpreter reads as its own on a command line.
fn special(c: char) -> bool {
    matches!(
        c,
        '(' | ')'
            | '['
            | ']'
            | '%'
            | '!'
            | '^'
            | '"'
            | '`'
            | '<'
            | '>'
            | '&'
            | '|'
            | ';'
            | ','
            | ' '
            | '*'
            | '?'
    )
}

/// `text` with each of the interpreter's own characters escaped by `^`.
fn escaped(text: &str) -> String {
    let mut out = String::with_capacity(text.len() * 2);
    for c in text.chars() {
        if special(c) {
            out.push('^');
        }
        out.push(c);
    }
    out
}

/// `arg` quoted as the C runtime reads an argument back (a quote escaped, the backslashes before
/// a quote and at the end doubled), then escaped for the interpreter.
fn argument(arg: &str) -> String {
    let mut quoted = String::with_capacity(arg.len() + 2);
    quoted.push('"');
    let mut backslashes = 0_usize;
    for c in arg.chars() {
        match c {
            '\\' => backslashes += 1,
            '"' => {
                quoted.extend(std::iter::repeat_n('\\', backslashes * 2 + 1));
                quoted.push('"');
                backslashes = 0;
            }
            other => {
                quoted.extend(std::iter::repeat_n('\\', backslashes));
                quoted.push(other);
                backslashes = 0;
            }
        }
    }
    quoted.extend(std::iter::repeat_n('\\', backslashes * 2));
    quoted.push('"');
    escaped(&quoted)
}

/// Whether `text` holds a character that cannot be safely escaped for `cmd.exe` (a line break
/// splits commands even after `^`, and NUL truncates the line: CVE-2024-24576 class).
fn unsafe_for_interpreter(text: &str) -> bool {
    text.contains(['\r', '\n', '\0'])
}

/// The command line the interpreter is given after `/d /s /c` to run the batch file `file` with
/// `args`: the whole in quotes (`/s` takes the outer pair off), the file and each argument escaped.
/// Returns `None` if `file` or any argument contains `\r`, `\n`, or `\0`.
#[must_use]
pub fn interpreter_line(file: &str, args: &[String]) -> Option<String> {
    if unsafe_for_interpreter(file) || args.iter().any(|arg| unsafe_for_interpreter(arg)) {
        return None;
    }
    let mut line =
        String::with_capacity(file.len() + args.iter().map(String::len).sum::<usize>() * 2 + 8);
    line.push('"');
    line.push_str(&escaped(file));
    for arg in args {
        line.push(' ');
        line.push_str(&argument(arg));
    }
    line.push('"');
    Some(line)
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::{interpreter_line, npm_shim};

    /// The shim npm writes for a command whose bin is a script.
    const NODE_SHIM: &str = "@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n\
        :start\r\nSETLOCAL\r\nCALL :find_dp0\r\nIF EXIST \"%dp0%\\node.exe\" (\r\n  \
        SET \"_prog=%dp0%\\node.exe\"\r\n) ELSE (\r\n  SET \"_prog=node\"\r\n)\r\n\
        endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & \
        \"%_prog%\"  \"%dp0%\\node_modules\\@a\\b\\cli.js\" %*\r\n";

    fn folder(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for (name, text) in files {
            let path = dir.path().join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }
        dir
    }

    #[test]
    fn npms_shim_is_the_script_it_names_run_by_node() {
        let dir = folder(&[("x.cmd", NODE_SHIM), ("node_modules/@a/b/cli.js", "")]);
        let script = dir.path().join(r"node_modules\@a\b\cli.js");
        let (node, before) = npm_shim(&dir.path().join("x.cmd")).unwrap();
        assert_eq!(node, PathBuf::from("node"), "node found on PATH");
        assert_eq!(before, [script.to_string_lossy().into_owned()]);
        // A `node.exe` beside the shim is the one it runs.
        std::fs::write(dir.path().join("node.exe"), "").unwrap();
        let (node, _) = npm_shim(&dir.path().join("x.cmd")).unwrap();
        assert_eq!(node, dir.path().join("node.exe"));
    }

    #[test]
    fn npms_shim_of_a_program_is_the_program_alone() {
        let shim = "@\"%~dp0\\node_modules\\x\\bin\\x.exe\"   %*\r\n";
        let dir = folder(&[("x.cmd", shim), ("node_modules/x/bin/x.exe", "")]);
        let program = dir.path().join(r"node_modules\x\bin\x.exe");
        assert_eq!(
            npm_shim(&dir.path().join("x.cmd")),
            Some((program, Vec::new()))
        );
    }

    #[test]
    fn another_batch_file_or_a_target_not_there_is_no_shim() {
        let dir = folder(&[
            ("tool.cmd", "@echo off\r\necho %*\r\n"),
            ("gone.cmd", NODE_SHIM),
            (
                "more.cmd",
                "@\"%~dp0\\node_modules\\x\\x.exe\" --flag %*\r\n",
            ),
            ("node_modules/x/x.exe", ""),
        ]);
        for name in ["tool.cmd", "gone.cmd", "more.cmd"] {
            assert_eq!(npm_shim(&dir.path().join(name)), None, "{name}");
        }
    }

    #[test]
    fn every_character_the_interpreter_reads_is_escaped() {
        let line = interpreter_line(
            r"C:\a b\x.cmd",
            &["a&calc".to_owned(), r#"say "hi"\"#.to_owned()],
        )
        .unwrap();
        assert_eq!(line, r#""C:\a^ b\x.cmd ^"a^&calc^" ^"say^ \^"hi\^"\\^"""#);
        assert_eq!(
            interpreter_line("x.cmd", &["%PATH%".to_owned()]).as_deref(),
            Some(r#""x.cmd ^"^%PATH^%^"""#)
        );
        for bad in ["a\ncalc", "a\rcalc", "a\0calc"] {
            assert_eq!(interpreter_line("x.cmd", &[bad.to_owned()]), None);
            assert_eq!(interpreter_line(bad, &[]), None);
        }
    }
}
