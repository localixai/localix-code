//! What `git status --porcelain=v2 --branch -z --untracked-files=all` says, read into the
//! branch and the three groups the Git view shows: conflicts, what is staged (the index
//! against HEAD, the first letter) and what changed (the working tree against the index, the
//! second letter). A file staged in part is in both.

/// Where HEAD is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Head {
    /// On this branch (which may have no commit yet).
    Branch(String),
    /// On a commit, no branch.
    Detached,
}

/// One path in a group, as status names it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Change {
    /// Under the project's folder, names joined by `/`.
    pub(crate) path: String,
    /// Where a rename or a copy came from: under the project when it is, else as the
    /// repository names it.
    pub(crate) from: Option<String>,
    /// One of `M A D R C T U !`.
    pub(crate) status: char,
}

/// The groups, each by path.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Groups {
    pub(crate) conflicts: Vec<Change>,
    pub(crate) staged: Vec<Change>,
    pub(crate) changes: Vec<Change>,
}

/// A status read whole.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Porcelain {
    pub(super) head: Head,
    /// HEAD's commit, abbreviated; none on a branch with no commit yet.
    pub(super) oid: Option<String>,
    pub(super) upstream: Option<String>,
    pub(super) ahead: u32,
    pub(super) behind: u32,
    pub(super) groups: Groups,
}

/// The status records in `text`, with paths made relative to `prefix` (the project's folder
/// under the repository's, `app/`, or empty): a path outside it is not the project's.
pub(super) fn parse(text: &str, prefix: &str) -> Porcelain {
    let mut read = Porcelain {
        head: Head::Detached,
        oid: None,
        upstream: None,
        ahead: 0,
        behind: 0,
        groups: Groups::default(),
    };
    let mut records = text.split('\0');
    while let Some(record) = records.next() {
        if let Some(header) = record.strip_prefix("# ") {
            branch_line(&mut read, header);
            continue;
        }
        // A rename's or a copy's first path is followed by where it came from, a record of its own.
        let from = if record.starts_with("2 ") {
            records.next()
        } else {
            None
        };
        entry(&mut read.groups, record, from, prefix);
    }
    for group in [
        &mut read.groups.conflicts,
        &mut read.groups.staged,
        &mut read.groups.changes,
    ] {
        group.sort_by(|a, b| a.path.cmp(&b.path));
    }
    read
}

/// One `# branch.…` header.
fn branch_line(read: &mut Porcelain, header: &str) {
    let Some((name, value)) = header.split_once(' ') else {
        return;
    };
    match name {
        "branch.oid" if value != "(initial)" => {
            read.oid = Some(value.chars().take(7).collect());
        }
        "branch.head" if value == "(detached)" => read.head = Head::Detached,
        "branch.head" => read.head = Head::Branch(value.into()),
        "branch.upstream" => read.upstream = Some(value.into()),
        "branch.ab" => {
            let mut counts = value
                .split(' ')
                .map(|count| count.trim_start_matches(['+', '-']).parse().unwrap_or(0));
            read.ahead = counts.next().unwrap_or(0);
            read.behind = counts.next().unwrap_or(0);
        }
        _ => {}
    }
}

/// One entry record, put in its groups.
fn entry(groups: &mut Groups, record: &str, from: Option<&str>, prefix: &str) {
    let fields = match record.as_bytes().first() {
        Some(b'1') => 9,
        Some(b'2') => 10,
        Some(b'u') => 11,
        Some(b'?') => 2,
        _ => return,
    };
    let mut parts = record.splitn(fields, ' ');
    let (Some(_), Some(xy)) = (parts.next(), parts.next()) else {
        return;
    };
    let path = if fields == 2 {
        Some(xy)
    } else {
        parts.nth(fields - 3)
    };
    let Some(path) = path.and_then(|path| path.strip_prefix(prefix)) else {
        return;
    };
    let from = from.map(|from| from.strip_prefix(prefix).unwrap_or(from).to_string());
    let change = |status: char| Change {
        path: path.into(),
        from: from.clone().filter(|_| matches!(status, 'R' | 'C')),
        status,
    };
    match fields {
        2 => groups.changes.push(change('U')),
        11 => groups.conflicts.push(change('!')),
        _ => {
            let mut letters = xy.chars();
            let (index, tree) = (letters.next(), letters.next());
            if let Some(letter) = index.filter(|letter| *letter != '.') {
                groups.staged.push(change(known(letter)));
            }
            if let Some(letter) = tree.filter(|letter| *letter != '.') {
                groups.changes.push(change(known(letter)));
            }
        }
    }
}

/// A status letter as the view shows it: one it does not know reads as modified.
fn known(letter: char) -> char {
    match letter {
        'M' | 'A' | 'D' | 'R' | 'C' | 'T' => letter,
        _ => 'M',
    }
}

#[cfg(test)]
#[path = "status_tests.rs"]
mod tests;
