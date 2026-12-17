//! Paths of the daemon's file methods: a root, a folder on
//! this machine, and paths inside it, relative, `/`-separated, never leaving it.

use crate::wire::{chars_within, text};

fn root(text: &str) -> Option<&str> {
    chars_within(text, 1, 4096).then_some(text)
}

/// Whether `part` begins with an ASCII Windows drive prefix such as `C:` or `c:foo`.
fn is_drive_prefix(part: &str) -> bool {
    let bytes = part.as_bytes();
    bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

/// Relative, `/`-separated, without `.` or `..` segments, Windows drive prefixes, `\` or NUL;
/// `""` is the root.
fn relative(text: &str) -> Option<&str> {
    let inside = text.is_empty()
        || (!text.starts_with('/')
            && !text.contains(['\\', '\0'])
            && text
                .split('/')
                .all(|part| !matches!(part, "" | "." | "..") && !is_drive_prefix(part)));
    (inside && chars_within(text, 0, 4096)).then_some(text)
}

fn entry(text: &str) -> Option<&str> {
    relative(text).filter(|path| !path.is_empty())
}

text!(
    /// A folder the daemon's file methods work in: 1 to 4096 characters, checked against the
    /// machine (absolute, real, inside what the device may reach) by the core, not here.
    Root,
    "a root",
    root
);

text!(
    /// A path inside a root; `""` is the root itself.
    RelativePath,
    "a path relative to the root, without . or .. segments",
    relative
);

text!(
    /// A path naming an entry inside a root, never the root itself.
    EntryPath,
    "a path to an entry inside the root",
    entry
);

impl RelativePath {
    /// The root itself, `""`.
    #[must_use]
    pub fn root() -> Self {
        Self(String::new())
    }
}

#[cfg(test)]
mod tests {
    use super::{EntryPath, RelativePath};

    #[test]
    fn drive_prefixes_are_refused_while_unix_colons_stay() {
        for bad in ["C:", "c:foo", "D:../secret", "a/C:foo", "a/z:bar/c"] {
            assert!(RelativePath::try_from(bad.to_owned()).is_err(), "{bad}");
            assert!(EntryPath::try_from(bad.to_owned()).is_err(), "{bad}");
        }
        for good in [
            "2026-12-17T12:00:00.log",
            "logs/2026-12-17T12:00:00.log",
            "foo:bar",
            ":leading",
        ] {
            assert!(RelativePath::try_from(good.to_owned()).is_ok(), "{good}");
            assert!(EntryPath::try_from(good.to_owned()).is_ok(), "{good}");
        }
    }
}
