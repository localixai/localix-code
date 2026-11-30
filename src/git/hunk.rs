//! One change block of a comparison as a patch of its own, for staging, unstaging or reverting
//! that block alone. The diff page names a block by its numbers and lines; the host reads the
//! comparison again and builds the patch only when a run of changed rows with exactly those
//! lines is still at those numbers, so a page that showed an older comparison never applies a
//! block to the wrong lines. The patch has no context (`git apply --unidiff-zero`).

use serde::Deserialize;

/// A run of changed rows as the page names it: where it starts on each side, how many lines
/// each side has, and its lines, `-` removed and `+` added, in the comparison's order.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Block {
    pub(crate) old_start: u32,
    pub(crate) old_lines: u32,
    pub(crate) new_start: u32,
    pub(crate) new_lines: u32,
    pub(crate) lines: Vec<String>,
}

/// One changed row of a comparison: its line as the patch writes it (`-two`), and whether the
/// file has no line end after it.
struct Row<'a> {
    line: &'a str,
    no_end: bool,
}

/// A run of changed rows, its numbers as a zero-context hunk writes them.
struct Run<'a> {
    old: (u32, u32),
    new: (u32, u32),
    rows: Vec<Row<'a>>,
}

impl Run<'_> {
    /// Whether `block` names this run. Its lines may carry Git's `\ No newline at end of file`
    /// after the line it belongs to, or leave it out.
    fn is(&self, block: &Block) -> bool {
        let lines: Vec<&String> = (block.lines.iter())
            .filter(|line| !line.starts_with('\\'))
            .collect();
        self.old == (block.old_start, block.old_lines)
            && self.new == (block.new_start, block.new_lines)
            && self.rows.len() == lines.len()
            && (self.rows.iter().zip(lines)).all(|(row, line)| row.line == line)
    }
}

/// The zero-context patch of `block` from `patch` (one file's comparison as Git printed it),
/// when `block` is a run of changed rows in it; none when it is not, or not any more.
pub(crate) fn patch_for(patch: &str, block: &Block) -> Option<String> {
    let at = patch
        .find("\n@@ ")
        .map(|at| at + 1)
        .or_else(|| patch.starts_with("@@ ").then_some(0))?;
    let header = patch.get(..at)?;
    let run = runs(patch.get(at..)?)
        .into_iter()
        .find(|run| run.is(block))?;
    let mut made = format!(
        "{header}@@ -{},{} +{},{} @@\n",
        run.old.0, run.old.1, run.new.0, run.new.1
    );
    for row in &run.rows {
        made.push_str(row.line);
        made.push('\n');
        if row.no_end {
            made.push_str("\\ No newline at end of file\n");
        }
    }
    Some(made)
}

/// The numbers a hunk header starts its sides at: `@@ -1,6 +1,7 @@` is 1 and 1.
fn starts(header: &str) -> Option<(u32, u32)> {
    let mut sides = header.strip_prefix("@@ -")?.split(' ');
    let old = sides.next()?;
    let new = sides.next()?.strip_prefix('+')?;
    let first = |side: &str| side.split(',').next()?.parse().ok();
    Some((first(old)?, first(new)?))
}

/// Every run of changed rows in the hunks of `body`.
fn runs(body: &str) -> Vec<Run<'_>> {
    let mut found: Vec<Run<'_>> = vec![];
    // The next line number on each side, and the run being read.
    let (mut old, mut new) = (0, 0);
    let mut open: Option<Run<'_>> = None;
    for line in body.split('\n') {
        if line.starts_with("@@") {
            found.extend(open.take());
            if let Some((from, to)) = starts(line) {
                (old, new) = (from, to);
            }
            continue;
        }
        if line.starts_with('\\') {
            if let Some(row) = open.as_mut().and_then(|run| run.rows.last_mut()) {
                row.no_end = true;
            }
            continue;
        }
        let removed = line.starts_with('-');
        if !removed && !line.starts_with('+') {
            // Context, or the end: a run ends here.
            found.extend(open.take());
            old += 1;
            new += 1;
            continue;
        }
        let run = open.get_or_insert_with(|| Run {
            // A side with no lines is placed after the line before the run.
            old: (old.saturating_sub(1), 0),
            new: (new.saturating_sub(1), 0),
            rows: vec![],
        });
        let (side, next) = if removed {
            (&mut run.old, &mut old)
        } else {
            (&mut run.new, &mut new)
        };
        if side.1 == 0 {
            side.0 = *next;
        }
        side.1 += 1;
        *next += 1;
        run.rows.push(Row {
            line,
            no_end: false,
        });
    }
    found.extend(open);
    found
}

#[cfg(test)]
#[path = "hunk_tests.rs"]
mod tests;
