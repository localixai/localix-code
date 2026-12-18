//! Pure parser and applier for multi-file text patches (`*** Begin Patch` … `*** End Patch`),
//! sans I/O (AGENTS.md R2, P1).

mod apply;
mod seek;
#[cfg(test)]
mod tests;

pub use apply::apply_update;

/// One file operation parsed from a patch document.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Hunk {
    /// Create a new file with `content`.
    Add {
        /// Target file path (relative to active working directory, `~`, or absolute).
        path: String,
        /// Full text content of the new file.
        content: String,
    },
    /// Remove an existing file.
    Delete {
        /// File path to delete.
        path: String,
    },
    /// Update an existing file in place, optionally moving it to `to`.
    Update {
        /// Source file path.
        path: String,
        /// Optional destination path when `*** Move to:` is present.
        to: Option<String>,
        /// Ordered edit chunks to apply to the file.
        chunks: Vec<Chunk>,
    },
}

/// One contiguous hunk of context, removed, and added lines inside an [`Hunk::Update`].
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Chunk {
    /// Optional anchor line after `@@ ` used to disambiguate matching locations.
    pub context: Option<String>,
    /// Lines expected in the original file (context + `-` lines).
    pub old: Vec<String>,
    /// Replacement lines (context + `+` lines).
    pub new: Vec<String>,
    /// Pairs of `(old_idx, new_idx)` identifying unchanged context lines.
    pub kept: Vec<(usize, usize)>,
    /// Whether this chunk is anchored at end-of-file (`*** End of File`).
    pub eof: bool,
}

impl Chunk {
    const fn is_empty(&self) -> bool {
        self.old.is_empty() && self.new.is_empty()
    }
}

const BEGIN: &str = "*** Begin Patch";
const END: &str = "*** End Patch";
const ADD: &str = "*** Add File: ";
const DELETE: &str = "*** Delete File: ";
const UPDATE: &str = "*** Update File: ";
const MOVE: &str = "*** Move to: ";
const END_OF_FILE: &str = "*** End of File";

/// Parses a `*** Begin Patch` … `*** End Patch` text into file [`Hunk`] operations.
///
/// Supports optional shell heredoc wrappers (`<<'EOF'`), multiple concatenated patches, and
/// updates without a leading `@@`.
///
/// # Errors
/// Returns a human-readable error naming the offending line number when the patch syntax is
/// invalid or changes no file.
pub fn parse(text: &str) -> Result<Vec<Hunk>, String> {
    let blank = text
        .lines()
        .take_while(|line| line.trim().is_empty())
        .count();
    let all: Vec<&str> = text.trim().lines().collect();
    let (first, body) = inside(&all)?;
    let mut hunks = Vec::new();
    let mut ended = Ended::No;
    for (index, line) in body.iter().enumerate() {
        let number = blank
            .saturating_add(first)
            .saturating_add(index)
            .saturating_add(1);
        let in_update = matches!(hunks.last(), Some(Hunk::Update { .. }));
        let probe = probed(line, in_update);
        ended = match (ended, probe) {
            (_, END) => Ended::Yes,
            (Ended::Yes | Ended::Begun, "") => ended,
            (Ended::Yes, BEGIN) => Ended::Begun,
            (Ended::Yes | Ended::Begun, _) if !is_header(probe) => {
                return Err(format!("invalid patch, line {number}: text after '{END}'"));
            }
            (Ended::No | Ended::Yes | Ended::Begun, _) => {
                step(&mut hunks, line)
                    .map_err(|why| format!("invalid patch, line {number}: {why}"))?;
                Ended::No
            }
        };
    }
    closed(&mut hunks)?;
    if hunks.is_empty() {
        return Err("invalid patch: it changes no file".to_owned());
    }
    Ok(hunks)
}

#[derive(Clone, Copy)]
enum Ended {
    No,
    Yes,
    Begun,
}

fn inside<'a>(all: &'a [&'a str]) -> Result<(usize, &'a [&'a str]), String> {
    let marked = |lines: &'a [&'a str]| match (lines.first(), lines.last()) {
        (Some(first), _) if first.trim() != BEGIN => {
            Err(format!("invalid patch: the first line must be '{BEGIN}'"))
        }
        (_, Some(last)) if last.trim() == END && lines.len() >= 2 => Ok(lines
            .get(1..lines.len().saturating_sub(1))
            .unwrap_or_default()),
        _ => Err(format!("invalid patch: the last line must be '{END}'")),
    };
    let heredoc = matches!(all.first(), Some(&("<<EOF" | "<<'EOF'" | "<<\"EOF\"")))
        && all.last().is_some_and(|last| last.ends_with("EOF"))
        && all.len() >= 4;
    match (marked(all), heredoc) {
        (Err(_), true) => {
            let inner = all.get(1..all.len().saturating_sub(1)).unwrap_or_default();
            Ok((2, marked(inner)?))
        }
        (found, _) => Ok((1, found?)),
    }
}

fn step(hunks: &mut Vec<Hunk>, line: &str) -> Result<(), String> {
    let in_update = matches!(hunks.last(), Some(Hunk::Update { .. }));
    let probe = probed(line, in_update);
    let named = |prefix: &str| {
        probe
            .strip_prefix(prefix)
            .map(|path| path.trim().to_owned())
    };
    let header = if let Some(path) = named(ADD) {
        Some(Hunk::Add {
            path,
            content: String::new(),
        })
    } else if let Some(path) = named(DELETE) {
        Some(Hunk::Delete { path })
    } else {
        named(UPDATE).map(|path| Hunk::Update {
            path,
            to: None,
            chunks: Vec::new(),
        })
    };
    if let Some(header) = header {
        closed(hunks)?;
        hunks.push(header);
        return Ok(());
    }
    match hunks.last_mut() {
        Some(Hunk::Add { content, .. }) => {
            let text = line.strip_prefix('+').ok_or_else(|| unexpected(line))?;
            content.push_str(text);
            content.push('\n');
            Ok(())
        }
        Some(Hunk::Update { to, chunks, .. }) => update_line(to, chunks, line),
        Some(Hunk::Delete { .. }) | None => Err(unexpected(line)),
    }
}

fn probed(line: &str, in_update: bool) -> &str {
    if in_update {
        line.trim_end()
    } else {
        line.trim()
    }
}

fn is_header(probe: &str) -> bool {
    [ADD, DELETE, UPDATE].iter().any(|h| probe.starts_with(h))
}

fn unexpected(line: &str) -> String {
    format!(
        "'{}' is not a section ('{ADD}p', '{DELETE}p', '{UPDATE}p') nor, in an add, a line \
         starting with '+'; in an update every line starts with ' ', '-' or '+'",
        line.trim()
    )
}

fn update_line(to: &mut Option<String>, chunks: &mut Vec<Chunk>, line: &str) -> Result<(), String> {
    let text = line.trim_end();
    let empty = chunks.last().is_some_and(Chunk::is_empty);
    let anchor = text == "@@" || text.starts_with("@@ ");
    if chunks.last().is_some_and(|chunk| chunk.eof) {
        if text.is_empty() {
            return Ok(());
        }
        if !anchor {
            return Err(format!("after '{END_OF_FILE}' only a '@@' line may follow"));
        }
    }
    if let Some(dest) = text
        .strip_prefix(MOVE)
        .filter(|_| chunks.is_empty() && to.is_none())
    {
        *to = Some(dest.trim().to_owned());
        return Ok(());
    }
    if anchor {
        if empty {
            let _popped = chunks.pop();
        }
        let context = text.strip_prefix("@@ ").map(str::to_owned);
        chunks.push(Chunk {
            context,
            ..Chunk::default()
        });
        return Ok(());
    }
    if text == END_OF_FILE {
        return match chunks.last_mut() {
            Some(chunk) if !empty => {
                chunk.eof = true;
                Ok(())
            }
            Some(_) | None => Err(format!("'{END_OF_FILE}' needs the hunk's lines before it")),
        };
    }
    if chunks.is_empty() {
        chunks.push(Chunk::default());
    }
    let Some(chunk) = chunks.last_mut() else {
        return Ok(());
    };
    if let Some(kept) = line
        .strip_prefix(' ')
        .or_else(|| line.is_empty().then_some(""))
    {
        chunk.kept.push((chunk.old.len(), chunk.new.len()));
        chunk.old.push(kept.to_owned());
        chunk.new.push(kept.to_owned());
    } else if let Some(added) = line.strip_prefix('+') {
        chunk.new.push(added.to_owned());
    } else if let Some(removed) = line.strip_prefix('-') {
        chunk.old.push(removed.to_owned());
    } else {
        return Err(unexpected(line));
    }
    Ok(())
}

fn closed(hunks: &mut [Hunk]) -> Result<(), String> {
    let Some(Hunk::Update { path, to, chunks }) = hunks.last_mut() else {
        return Ok(());
    };
    if chunks.last().is_some_and(Chunk::is_empty) {
        let _popped = chunks.pop();
    }
    if chunks.is_empty() && to.is_none() {
        return Err(format!("invalid patch: the update of {path} has no hunks"));
    }
    Ok(())
}
