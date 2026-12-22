//! One change block found again in a file's diff: the block a client names is looked for in the
//! diff read now, with the whole file as context, and is found only where exactly its lines are
//! at its numbers. Found, it becomes a patch of its own with no context, which
//! `git apply --unidiff-zero` takes. A block that moved or changed is not found: the client saw
//! an older diff and reads it again.

use localixd_contracts::ext::git::GitBlock;

/// One changed line of a run, and whether git marked it as having no line end.
struct Row<'a> {
    line: &'a str,
    no_end: bool,
}

/// A run of changed lines: where each side starts and how many lines it has, and the lines.
struct Run<'a> {
    old: (u64, u64),
    new: (u64, u64),
    rows: Vec<Row<'a>>,
}

impl Run<'_> {
    /// Whether this run is `block`: its numbers, and its lines in order (the block's own
    /// no-line-end marks aside, as git writes those and a client may keep them).
    fn is(&self, block: &GitBlock) -> bool {
        let lines: Vec<&String> = (block.lines.iter())
            .filter(|line| !line.starts_with('\\'))
            .collect();
        self.old == (block.old_start.get(), block.old_lines.get())
            && self.new == (block.new_start.get(), block.new_lines.get())
            && self.rows.len() == lines.len()
            && (self.rows.iter().zip(lines)).all(|(row, line)| row.line == line)
    }
}

/// The patch of `block` alone, from `patch`, the file's diff with the whole file as context;
/// none when the block is not there as it was seen.
#[must_use]
pub(crate) fn patch_for(patch: &str, block: &GitBlock) -> Option<String> {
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

/// Where each side of a hunk's header (`@@ -a,b +c,d @@`) starts.
fn starts(header: &str) -> Option<(u64, u64)> {
    let mut sides = header.strip_prefix("@@ -")?.split(' ');
    let old = sides.next()?;
    let new = sides.next()?.strip_prefix('+')?;
    let first = |side: &str| side.split(',').next()?.parse().ok();
    Some((first(old)?, first(new)?))
}

/// Every run of changed lines in the hunks of `body`, numbered as a zero-context hunk numbers
/// them: a side with no lines starts after the line before the run.
fn runs(body: &str) -> Vec<Run<'_>> {
    let mut found: Vec<Run<'_>> = vec![];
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
            found.extend(open.take());
            old = old.saturating_add(1);
            new = new.saturating_add(1);
            continue;
        }
        let run = open.get_or_insert_with(|| Run {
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
        side.1 = side.1.saturating_add(1);
        *next = next.saturating_add(1);
        run.rows.push(Row {
            line,
            no_end: false,
        });
    }
    found.extend(open);
    found
}

#[cfg(test)]
mod tests {
    use localixd_contracts::wire::Count;

    use super::*;

    /// `one two three four five six` (no line end after `six`) changed to `TWO` and `seven`
    /// added, as git 2.50 printed it with the whole file as context.
    const PATCH: &str = concat!(
        "diff --git a/f.txt b/f.txt\n",
        "index 55a2cc0..72301e8 100644\n",
        "--- a/f.txt\n",
        "+++ b/f.txt\n",
        "@@ -1,6 +1,7 @@\n",
        " one\n",
        "-two\n",
        "+TWO\n",
        " three\n",
        " four\n",
        " five\n",
        "-six\n",
        "\\ No newline at end of file\n",
        "+six\n",
        "+seven\n",
        "\\ No newline at end of file\n",
    );

    fn block(old: (u64, u64), new: (u64, u64), lines: &[&str]) -> GitBlock {
        let n = |n: u64| Count::new(n).unwrap();
        GitBlock {
            old_start: n(old.0),
            old_lines: n(old.1),
            new_start: n(new.0),
            new_lines: n(new.1),
            lines: lines.iter().map(ToString::to_string).collect(),
        }
    }

    #[test]
    fn a_block_still_there_is_a_patch_of_its_own() {
        let first = block((2, 1), (2, 1), &["-two", "+TWO"]);
        assert_eq!(
            patch_for(PATCH, &first).as_deref(),
            Some(concat!(
                "diff --git a/f.txt b/f.txt\n",
                "index 55a2cc0..72301e8 100644\n",
                "--- a/f.txt\n",
                "+++ b/f.txt\n",
                "@@ -2,1 +2,1 @@\n",
                "-two\n",
                "+TWO\n",
            ))
        );
        let last = block((6, 1), (6, 2), &["-six", "+six", "+seven"]);
        let made = patch_for(PATCH, &last).unwrap();
        assert!(made.ends_with(concat!(
            "@@ -6,1 +6,2 @@\n",
            "-six\n",
            "\\ No newline at end of file\n",
            "+six\n",
            "+seven\n",
            "\\ No newline at end of file\n",
        )));
    }

    #[test]
    fn a_block_that_moved_or_changed_is_not_found() {
        for gone in [
            block((3, 1), (3, 1), &["-two", "+TWO"]),
            block((2, 1), (2, 1), &["-two", "+Two"]),
            block((2, 1), (2, 0), &["-two"]),
            block((6, 1), (6, 2), &["-six", "+six"]),
        ] {
            assert_eq!(patch_for(PATCH, &gone), None, "{gone:?}");
        }
        let binary = "Binary files a/x and b/x differ\n";
        assert_eq!(patch_for(binary, &block((1, 1), (1, 1), &[])), None);
    }

    #[test]
    fn an_added_run_is_placed_after_the_line_before_it() {
        let patch = concat!("--- a/g\n+++ b/g\n@@ -1,2 +1,4 @@\n", " a\n+x\n+y\n b\n");
        let added = block((1, 0), (2, 2), &["+x", "+y"]);
        assert!(
            patch_for(patch, &added)
                .unwrap()
                .ends_with("@@ -1,0 +2,2 @@\n+x\n+y\n")
        );
        let new_file = "--- /dev/null\n+++ b/n\n@@ -0,0 +1 @@\n+a\n";
        assert!(patch_for(new_file, &block((0, 0), (1, 1), &["+a"])).is_some());
    }

    #[test]
    fn a_clients_no_newline_marks_are_taken_as_git_writes_them() {
        let marked = block(
            (6, 1),
            (6, 2),
            &[
                "-six",
                "\\ No newline at end of file",
                "+six",
                "+seven",
                "\\ No newline at end of file",
            ],
        );
        assert!(patch_for(PATCH, &marked).is_some());
    }
}
