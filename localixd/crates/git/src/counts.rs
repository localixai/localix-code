//! What a status reads beside `git status`, as pure readers of git's words: the lines each
//! file's change adds and removes (`git diff --numstat -z`), the operation under way (the
//! pseudo-refs `cat-file --batch-check` finds), the remote a push with no upstream goes to
//! (`git remote`), and the lines of a file git does not track yet.

use std::collections::BTreeMap;

use localixd_contracts::ext::git::{GIT_FILES, GitLines, GitOperation};
use localixd_contracts::wire::{Count, MAX_SAFE};

/// Maximum numstat records retained from one diff (S6).
const MAX_NUMSTAT: usize = GIT_FILES * 4;

/// The pseudo-refs asked for, one a line, in the order [`operation`] reads their answers.
pub(crate) const UNDER_WAY: &[u8] = b"MERGE_HEAD\nREBASE_HEAD\nCHERRY_PICK_HEAD\nREVERT_HEAD\n";

/// Each file's lines in `git diff --numstat -z` output, by the path it went to; a binary file
/// (`-` for its counts) has none.
#[must_use]
pub fn parse_numstat(text: &str) -> BTreeMap<String, GitLines> {
    let mut read = BTreeMap::new();
    let mut records = text.split('\0');
    while let Some(record) = records.next() {
        let mut fields = record.splitn(3, '\t');
        let (Some(added), Some(removed), Some(path)) =
            (fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        // A rename's paths follow as two records of their own: where from, where to.
        let path = if path.is_empty() {
            records.next();
            records.next()
        } else {
            Some(path)
        };
        let lines = added.parse::<u64>().ok().zip(removed.parse::<u64>().ok());
        if let (Some(path), Some((added, removed))) = (path.filter(|path| !path.is_empty()), lines)
        {
            if read.len() >= MAX_NUMSTAT {
                break;
            }
            read.insert(
                path.to_owned(),
                GitLines {
                    added: count(added),
                    removed: count(removed),
                },
            );
        }
    }
    read
}

/// The operation under way from `cat-file --batch-check`'s answer to [`UNDER_WAY`]: the first
/// pseudo-ref that names a commit.
#[must_use]
pub fn operation(text: &str) -> Option<GitOperation> {
    let kinds = [
        GitOperation::Merge,
        GitOperation::Rebase,
        GitOperation::CherryPick,
        GitOperation::Revert,
    ];
    text.lines()
        .zip(kinds)
        .find(|(line, _)| !line.ends_with(" missing"))
        .map(|(_, kind)| kind)
}

/// The remote a push with no upstream goes to, from `git remote -v`: `origin`, else the only
/// one; with its fetch address, any user name and password in it left out.
#[must_use]
pub fn push_remote(text: &str) -> Option<(String, Option<String>)> {
    let mut remotes: Vec<(&str, Option<&str>)> = Vec::new();
    for line in text.lines() {
        let mut words = line.split_whitespace();
        let Some(name) = words.next() else { continue };
        let url = words.next();
        let fetch = words.next().is_none_or(|kind| kind == "(fetch)");
        match remotes.iter_mut().find(|(known, _)| *known == name) {
            Some(known) if fetch && url.is_some() => known.1 = url,
            Some(_) => {}
            None => remotes.push((name, url.filter(|_| fetch))),
        }
    }
    let chosen = match remotes.as_slice() {
        [only] => Some(*only),
        _ => remotes.iter().find(|(name, _)| *name == "origin").copied(),
    };
    chosen.map(|(name, url)| (name.to_owned(), url.map(without_credentials)))
}

/// A remote's address with the user name and password of a URL left out: what a client may show
/// and read an owner and a name from, never a token. An address of the form `user@host:path`
/// names a user and no secret, and is kept.
#[must_use]
pub fn without_credentials(url: &str) -> String {
    let Some((scheme, rest)) = url.split_once("://") else {
        return url.to_owned();
    };
    let end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let (authority, path) = rest.split_at(end);
    let host = authority
        .rsplit_once('@')
        .map_or(authority, |(_, host)| host);
    format!("{scheme}://{host}{path}")
}

/// The lines of an untracked file's `bytes`, all added; none for a binary file (a NUL in its
/// first 8000 bytes).
#[must_use]
pub fn untracked_lines(bytes: &[u8]) -> Option<GitLines> {
    if bytes.iter().take(8000).any(|byte| *byte == 0) {
        return None;
    }
    let ends = bytes.split(|byte| *byte == b'\n').count().saturating_sub(1);
    let open = bytes.last().is_some_and(|byte| *byte != b'\n');
    let lines = u64::try_from(ends).ok()?.saturating_add(u64::from(open));
    Some(GitLines {
        added: count(lines),
        removed: count(0),
    })
}

fn count(n: u64) -> Count {
    Count::new(n.min(MAX_SAFE)).unwrap_or(Count::constant::<0>())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines(added: u64, removed: u64) -> GitLines {
        GitLines {
            added: count(added),
            removed: count(removed),
        }
    }

    #[test]
    fn numstat_counts_each_path_a_rename_under_where_it_went_a_binary_file_not_at_all() {
        let text = "3\t1\tsrc/a.rs\0-\t-\tlogo.png\0\
                    2\t0\t\0old name.txt\0new name.txt\0";
        let read = parse_numstat(text);
        assert_eq!(read.get("src/a.rs"), Some(&lines(3, 1)));
        assert_eq!(read.get("new name.txt"), Some(&lines(2, 0)));
        assert!(!read.contains_key("logo.png") && !read.contains_key("old name.txt"));
    }

    #[test]
    fn the_operation_is_the_first_pseudo_ref_found() {
        let none = "MERGE_HEAD missing\nREBASE_HEAD missing\nCHERRY_PICK_HEAD missing\n\
                    REVERT_HEAD missing\n";
        assert_eq!(operation(none), None);
        let picked = none.replace("CHERRY_PICK_HEAD missing", "abc123 commit 200");
        assert_eq!(operation(&picked), Some(GitOperation::CherryPick));
        let merging = none.replace("MERGE_HEAD missing", "abc123 commit 200");
        assert_eq!(operation(&merging), Some(GitOperation::Merge));
    }

    #[test]
    fn a_push_goes_to_origin_or_the_only_remote() {
        let name = |text: &str| push_remote(text).map(|(name, _)| name);
        assert_eq!(name("origin\nfork\n").as_deref(), Some("origin"));
        assert_eq!(name("fork\n").as_deref(), Some("fork"));
        assert_eq!(name("fork\nmirror\n"), None);
        assert_eq!(name(""), None);
    }

    #[test]
    fn a_remotes_fetch_address_is_read_without_credentials() {
        let listed = "fork\thttps://example.org/f.git (fetch)\nfork\thttps://example.org/f.git (push)\n\
                      origin\thttps://ana:ghp_secret@github.com/ana/shop.git (fetch)\n\
                      origin\tgit@github.com:ana/shop.git (push)\n";
        assert_eq!(
            push_remote(listed),
            Some((
                "origin".to_owned(),
                Some("https://github.com/ana/shop.git".to_owned())
            ))
        );
        assert_eq!(
            without_credentials("ssh://git:pw@host:22/a/b?x=@y"),
            "ssh://host:22/a/b?x=@y"
        );
        assert_eq!(
            without_credentials("git@github.com:a/b.git"),
            "git@github.com:a/b.git"
        );
        assert_eq!(
            without_credentials("https://github.com/a/b"),
            "https://github.com/a/b"
        );
        assert_eq!(without_credentials("/srv/bare.git"), "/srv/bare.git");
    }

    #[test]
    fn an_untracked_file_is_its_lines_added_unless_it_is_binary() {
        assert_eq!(untracked_lines(b"a\nb\n"), Some(lines(2, 0)));
        assert_eq!(untracked_lines(b"a\nb"), Some(lines(2, 0)));
        assert_eq!(untracked_lines(b""), Some(lines(0, 0)));
        assert_eq!(untracked_lines(b"PNG\0\x01"), None);
    }
}
