//! Each adapter's `migrations.sum`: every file's SHA-384 as sqlx checksums it, and no line
//! committed at git `HEAD` changed or gone (AGENTS.md, Migrations, "Applied files never
//! change").

use std::process::Command;

use sha2::{Digest, Sha384};
use std::fmt::Write as _;

use crate::source::{Migration, root};

/// The lowercase hexadecimal SHA-384 of `bytes`.
fn sha384(bytes: &[u8]) -> String {
    Sha384::digest(bytes)
        .iter()
        .fold(String::new(), |mut out, b| {
            write!(out, "{b:02x}").unwrap();
            out
        })
}

/// The lines of a snapshot that are not blank.
fn lines(text: &str) -> Vec<String> {
    text.lines()
        .map(|l| l.trim_end_matches('\r').to_owned())
        .filter(|l| !l.trim().is_empty())
        .collect()
}

/// The snapshot as committed at `HEAD`: its lines, none when it is not committed yet, or why git
/// could not say. The path is the workspace's own (`./`), wherever the workspace sits in the
/// repository (`server/` of localix-code).
fn committed(sum: &str) -> Result<Vec<String>, String> {
    let out = Command::new("git")
        .args(["show", &format!("HEAD:./{sum}")])
        .current_dir(root())
        .output()
        .map_err(|e| format!("git did not start: {e}"))?;
    if out.status.success() {
        return Ok(lines(&String::from_utf8_lossy(&out.stdout)));
    }
    let err = String::from_utf8_lossy(&out.stderr).into_owned();
    let not_there = [
        "does not exist",
        "exists on disk, but not in",
        "invalid object name",
        "bad revision",
    ];
    if not_there.iter().any(|w| err.contains(w)) {
        Ok(Vec::new())
    } else {
        Err(format!("git show HEAD:{sum} failed: {err}"))
    }
}

/// `adapter`'s snapshot lists every file in order with its checksum, and keeps every committed
/// line.
pub(crate) fn applied_never_edited(adapter: &str, files: &[Migration]) -> Vec<String> {
    let sum = format!("{adapter}/migrations.sum");
    let text = std::fs::read_to_string(root().join(&sum)).unwrap_or_default();
    let have = lines(&text);
    let want: Vec<String> = files
        .iter()
        .map(|m| format!("{}  {}", sha384(&m.bytes), m.file))
        .collect();
    let mut wrong = Vec::new();
    if have != want {
        wrong.push(format!(
            "{sum} must be exactly these lines (shasum -a 384 *.sql):\n{}",
            want.join("\n")
        ));
    }
    match committed(&sum) {
        Ok(old) => wrong.extend(
            old.into_iter()
                .filter(|l| !have.contains(l))
                .map(|l| format!("a line committed at HEAD changed or is gone: {l}; an applied file never changes, a fix is a new file")),
        ),
        Err(why) => wrong.push(why),
    }
    wrong
}
