//! Applies parsed patch [`Chunk`]s to a file's UTF-8 content, preserving line endings and
//! unchanged context lines while surfacing actionable line-numbered hints on mismatch.

use std::fmt::Write as _;

use super::Chunk;
use super::seek::{nearest, seek};

const WHOLE_LINES: usize = 300;
const WHOLE_CHARS: usize = 12_000;
const AROUND: usize = 6;

struct Edit<'a> {
    at: usize,
    len: usize,
    with: &'a [String],
}

/// Applies `chunks` in file order to `content`, returning the updated file text.
///
/// `shown` names the file in mismatch diagnostics.
///
/// # Errors
/// Returns an error naming the unmatched lines and showing either the full file (when short) or
/// the nearest numbered snippet to copy from.
pub fn apply_update(content: &str, chunks: &[Chunk], shown: &str) -> Result<String, String> {
    if chunks.is_empty() {
        return Ok(content.to_owned());
    }
    let rows: Vec<(&str, &str)> = content.split_inclusive('\n').map(ending).collect();
    let lines: Vec<&str> = rows.iter().map(|(text, _)| *text).collect();
    let preferred = rows
        .iter()
        .map(|(_, end)| *end)
        .find(|end| !end.is_empty())
        .unwrap_or("\n");
    let mut out = String::with_capacity(content.len());
    let mut next = 0_usize;
    for edit in locate(&lines, chunks, shown)? {
        copy(&mut out, rows.get(next..edit.at), preferred);
        for text in edit.with {
            out.push_str(text);
            out.push_str(preferred);
        }
        next = next.max(edit.at.saturating_add(edit.len));
    }
    copy(&mut out, rows.get(next..), preferred);
    Ok(out)
}

fn copy(out: &mut String, rows: Option<&[(&str, &str)]>, preferred: &str) {
    for &(text, end) in rows.unwrap_or_default() {
        out.push_str(text);
        if end.is_empty() {
            out.push_str(preferred);
        } else {
            out.push_str(end);
        }
    }
}

fn ending(row: &str) -> (&str, &str) {
    if let Some(text) = row.strip_suffix("\r\n") {
        (text, "\r\n")
    } else if let Some(text) = row.strip_suffix('\n') {
        (text, "\n")
    } else {
        (row, "")
    }
}

fn locate<'a>(lines: &[&str], chunks: &'a [Chunk], shown: &str) -> Result<Vec<Edit<'a>>, String> {
    let mut edits = Vec::new();
    let mut from = 0_usize;
    for chunk in chunks {
        let mut anchor = None;
        if let Some(context) = &chunk.context {
            let anchor_line = std::slice::from_ref(context);
            let at = seek(lines, anchor_line, from, false).ok_or_else(|| {
                let why = format!("could not find the line `{context}` in {shown}\n");
                missed(lines, &why, anchor_line, shown)
            })?;
            anchor = Some(at);
            from = at;
        }
        if chunk.old.is_empty() {
            let insert_at = anchor.map_or(lines.len(), |at| at.saturating_add(1));
            edits.push(Edit {
                at: insert_at,
                len: 0,
                with: &chunk.new,
            });
            from = anchor.map_or(from, |at| at.saturating_add(1));
            continue;
        }
        let mut old = chunk.old.as_slice();
        let mut new = chunk.new.as_slice();
        let mut found = seek(lines, old, from, chunk.eof);
        if found.is_none() && old.last().is_some_and(String::is_empty) {
            old = old.split_last().map_or(old, |(_, rest)| rest);
            if new.last().is_some_and(String::is_empty) {
                new = new.split_last().map_or(new, |(_, rest)| rest);
            }
            found = seek(lines, old, from, chunk.eof);
        }
        let Some(at) = found else {
            return Err(not_found(lines, &chunk.old, shown));
        };
        edits.extend(changes(chunk, old.len(), new, at));
        from = at.saturating_add(old.len());
    }
    edits.sort_by_key(|edit| edit.at);
    Ok(edits)
}

fn not_found(lines: &[&str], old: &[String], shown: &str) -> String {
    let why = format!(
        "could not find these lines in {shown}:\n{}\n",
        old.join("\n")
    );
    missed(lines, &why, old, shown)
}

fn missed(lines: &[&str], why: &str, old: &[String], shown: &str) -> String {
    let chars: usize = lines.iter().map(|line| line.len().saturating_add(1)).sum();
    if lines.len() <= WHOLE_LINES && chars <= WHOLE_CHARS {
        let out = format!("{why}{shown} as it is now:\n");
        return numbered(out, lines, 0, lines.len());
    }
    match nearest(lines, old) {
        Some(at) => {
            let from = at.saturating_sub(AROUND);
            let to = at
                .saturating_add(old.len())
                .saturating_add(AROUND)
                .min(lines.len());
            let out = format!(
                "{why}The nearest lines in {shown}, from line {}:\n",
                from.saturating_add(1)
            );
            numbered(out, lines, from, to)
        }
        None => format!("{why}Read the file again and copy them exactly, indentation included"),
    }
}

fn numbered(mut out: String, lines: &[&str], from: usize, to: usize) -> String {
    for (number, line) in lines.iter().enumerate().take(to).skip(from) {
        let _infallible = writeln!(out, "{:>6}\t{line}", number.saturating_add(1));
    }
    out.push_str("Copy the file's lines exactly, indentation included, without the numbers");
    out
}

fn changes<'a>(chunk: &Chunk, old_len: usize, new: &'a [String], at: usize) -> Vec<Edit<'a>> {
    let part = |from: usize, to: usize| new.get(from..to).unwrap_or_default();
    let (mut old_at, mut new_at) = (0_usize, 0_usize);
    let mut edits = Vec::new();
    for &(old_kept, new_kept) in &chunk.kept {
        if old_kept >= old_len || new_kept >= new.len() {
            break;
        }
        if (old_at, new_at) != (old_kept, new_kept) {
            edits.push(Edit {
                at: at.saturating_add(old_at),
                len: old_kept.saturating_sub(old_at),
                with: part(new_at, new_kept),
            });
        }
        old_at = old_kept.saturating_add(1);
        new_at = new_kept.saturating_add(1);
    }
    if (old_at, new_at) != (old_len, new.len()) {
        edits.push(Edit {
            at: at.saturating_add(old_at),
            len: old_len.saturating_sub(old_at),
            with: part(new_at, new.len()),
        });
    }
    edits
}
