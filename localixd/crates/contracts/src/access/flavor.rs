//! How a system writes an absolute path, as data the edge gives (R6): what is absolute, how it is
//! walked (`.`, `..`, repeated separators) and written back, and whether one is inside another by
//! whole components. A folder crosses the wire as its system's own absolute path, `/…` on Unix,
//! `C:\…` or `\\server\share\…` on Windows; the verbatim and device forms (`\\?\`, `\\.\`) are the
//! edge's alone and absolute for nobody here.

use serde::{Deserialize, Serialize};

/// The way paths are written on the machine the daemon runs on, told by the edge.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PathFlavor {
    /// `/`-separated, absolute from `/`, names compared exactly.
    #[default]
    Posix,
    /// `\` or `/`-separated, absolute from a drive (`C:\`) or a share (`\\server\share`), written
    /// with `\` and an upper-case drive, names compared without regard to case.
    Windows,
}

/// Where an absolute path starts: Unix's root, a drive or a share.
#[derive(Debug, Clone, Copy)]
enum Start<'a> {
    Root,
    Drive(char),
    Share(&'a str, &'a str),
}

/// An absolute path cut into where it starts and its components once walked.
struct Walked<'a> {
    start: Start<'a>,
    parts: Vec<&'a str>,
}

impl PathFlavor {
    /// Whether `path` is absolute on this system.
    #[must_use]
    pub fn is_absolute(self, path: &str) -> bool {
        self.start(path).is_some()
    }

    /// Whether `path` is `folder` or inside it, both absolute, compared by whole components (`/r2`
    /// is not inside `/r`, `/r/../x` is not inside `/r`). A relative path is inside nothing.
    #[must_use]
    pub fn within(self, path: &str, folder: &str) -> bool {
        let (Some(path), Some(folder)) = (self.walk(path), self.walk(folder)) else {
            return false;
        };
        let same = |a: &str, b: &str| match self {
            Self::Posix => a == b,
            Self::Windows => folded(a, b),
        };
        let start = match (path.start, folder.start) {
            (Start::Root, Start::Root) => true,
            (Start::Drive(a), Start::Drive(b)) => a == b,
            (Start::Share(server, share), Start::Share(at, named)) => {
                same(server, at) && same(share, named)
            }
            _ => false,
        };
        start
            && path.parts.len() >= folder.parts.len()
            && path
                .parts
                .iter()
                .zip(&folder.parts)
                .all(|(a, b)| same(a, b))
    }

    /// `path` written as the system walks it: absolute, no `.`, `..` or repeated separator, no
    /// trailing separator but a root's (`/`, `C:\`); on Windows with `\` and an upper-case drive.
    /// None for a path that is not absolute here.
    #[must_use]
    pub fn normal(self, path: &str) -> Option<String> {
        let walked = self.walk(path)?;
        let mut out = String::with_capacity(path.len());
        let separator = match walked.start {
            Start::Root => '/',
            Start::Drive(drive) => {
                out.push(drive);
                out.push(':');
                '\\'
            }
            Start::Share(server, share) => {
                out.push_str("\\\\");
                out.push_str(server);
                out.push('\\');
                out.push_str(share);
                '\\'
            }
        };
        for part in &walked.parts {
            out.push(separator);
            out.push_str(part);
        }
        if walked.parts.is_empty() && !matches!(walked.start, Start::Share(..)) {
            out.push(separator);
        }
        Some(out)
    }

    /// The folder an absolute path is in, written as [`PathFlavor::normal`] writes it; none for a
    /// path that is not absolute here or is a root.
    #[must_use]
    pub fn parent(self, path: &str) -> Option<String> {
        let walked = self.walk(path)?;
        let last = walked.parts.last()?;
        let normal = self.normal(path)?;
        let cut = normal.len().checked_sub(last.len() + 1)?;
        let folder = normal.get(..cut)?;
        Some(match walked.start {
            Start::Root if folder.is_empty() => "/".to_owned(),
            Start::Drive(_) if folder.len() == 2 => format!("{folder}\\"),
            Start::Root | Start::Drive(_) | Start::Share(..) => folder.to_owned(),
        })
    }

    /// The share an absolute path is on (`\\\\server\\share`), which another machine holds; none for a
    /// path on this machine's own disks.
    #[must_use]
    pub fn share(self, path: &str) -> Option<String> {
        match self.start(path)?.0 {
            Start::Share(server, share) => Some(format!("\\\\{server}\\{share}")),
            Start::Root | Start::Drive(_) => None,
        }
    }

    /// Where an absolute path starts and the rest after it; none for one that is not absolute.
    fn start(self, path: &str) -> Option<(Start<'_>, &str)> {
        match self {
            Self::Posix => path.strip_prefix('/').map(|rest| (Start::Root, rest)),
            Self::Windows => windows_start(path),
        }
    }

    fn walk(self, path: &str) -> Option<Walked<'_>> {
        let (start, rest) = self.start(path)?;
        let mut parts = Vec::with_capacity(rest.len() / 8 + 1);
        let split: &[char] = match self {
            Self::Posix => &['/'],
            Self::Windows => &['/', '\\'],
        };
        for part in rest.split(split) {
            match part {
                "" | "." => {}
                // `..` at a root stays there, as the system has it.
                ".." => {
                    parts.pop();
                }
                name => parts.push(name),
            }
        }
        Some(Walked { start, parts })
    }
}

fn separator(c: char) -> bool {
    matches!(c, '/' | '\\')
}

/// A drive's root (`C:\`, `c:/`) or a share (`\\server\share`), and what follows; none for a
/// relative path, a drive's current folder (`C:x`) or a verbatim or device path (`\\?\`, `\\.\`).
fn windows_start(path: &str) -> Option<(Start<'_>, &str)> {
    let mut chars = path.chars();
    match (chars.next(), chars.next(), chars.next()) {
        (Some(drive), Some(':'), Some(after))
            if drive.is_ascii_alphabetic() && separator(after) =>
        {
            Some((Start::Drive(drive.to_ascii_uppercase()), path.get(3..)?))
        }
        (Some(a), Some(b), _) if separator(a) && separator(b) => {
            let mut rest = path.get(2..)?.splitn(3, separator);
            let server = rest
                .next()
                .filter(|server| !matches!(*server, "" | "?" | "."))?;
            let share = rest.next().filter(|share| !share.is_empty())?;
            Some((Start::Share(server, share), rest.next().unwrap_or("")))
        }
        _ => None,
    }
}

/// Whether two names are the same without regard to case, as Windows compares them.
fn folded(a: &str, b: &str) -> bool {
    a.chars()
        .flat_map(char::to_uppercase)
        .eq(b.chars().flat_map(char::to_uppercase))
}

#[cfg(test)]
mod tests {
    use super::PathFlavor::{Posix, Windows};

    #[test]
    fn a_posix_folder_holds_itself_and_what_is_under_it_by_whole_components() {
        assert!(Posix.within("/r", "/r"));
        assert!(Posix.within("/r/a/b", "/r"));
        assert!(Posix.within("/r/a/", "/r/"));
        assert!(Posix.within("/r/./a", "/r"));
        assert!(Posix.within("/anything", "/"));
        assert!(!Posix.within("/r2", "/r"));
        assert!(!Posix.within("/r/../x", "/r"));
        assert!(!Posix.within("/", "/r"));
        assert!(!Posix.within("r/a", "/r"));
        assert!(!Posix.within("/r/a", "r"));
        assert!(!Posix.within("/R/a", "/r"));
        // A name that starts with two dots is a name, not a step up.
        assert!(Posix.within("/r/..a", "/r"));
        // On Unix a backslash is part of a name.
        assert!(!Posix.within("/r\\a", "/r"));
    }

    #[test]
    fn a_posix_path_is_written_as_walked() {
        assert_eq!(Posix.normal("/a//b/./c/../d/").as_deref(), Some("/a/b/d"));
        assert_eq!(Posix.normal("/..").as_deref(), Some("/"));
        assert_eq!(Posix.normal("/").as_deref(), Some("/"));
        assert_eq!(Posix.normal("a/b"), None);
        assert_eq!(Posix.normal("C:\\a"), None);
    }

    #[test]
    fn a_windows_path_is_absolute_from_a_drive_or_a_share_only() {
        for absolute in [
            "C:\\",
            "c:/x",
            "D:\\a\\b",
            "\\\\srv\\share",
            "//srv/share/x",
        ] {
            assert!(Windows.is_absolute(absolute), "{absolute}");
        }
        let relative = [
            "",
            "a\\b",
            "\\a",
            "/a",
            "C:",
            "C:a",
            "\\\\srv",
            "\\\\srv\\",
            "\\\\?\\C:\\a",
            "\\\\.\\pipe\\x",
            "1:\\a",
        ];
        for path in relative {
            assert!(!Windows.is_absolute(path), "{path}");
        }
    }

    #[test]
    fn a_windows_path_is_written_with_backslashes_and_an_upper_case_drive() {
        let cases = [
            ("c:\\Users\\dev\\", "C:\\Users\\dev"),
            ("C:/a//b/./c/../d", "C:\\a\\b\\d"),
            ("C:\\..", "C:\\"),
            ("c:/", "C:\\"),
            ("\\\\srv\\share\\a\\..\\..", "\\\\srv\\share"),
            ("//srv/share/x/", "\\\\srv\\share\\x"),
        ];
        for (given, written) in cases {
            assert_eq!(Windows.normal(given).as_deref(), Some(written), "{given}");
        }
        assert_eq!(Windows.normal("/a"), None);
    }

    #[test]
    fn a_share_is_a_windows_paths_server_and_name() {
        let share = Windows.share("//srv/share/x/..").unwrap();
        assert_eq!(share, "\\\\srv\\share");
        assert!(Windows.within("\\\\SRV\\share\\a", &share));
        assert_eq!(Windows.share("C:\\x"), None);
        assert_eq!(Posix.share("//srv/share"), None);
    }

    #[test]
    fn a_path_is_in_the_folder_before_its_last_name() {
        assert_eq!(Posix.parent("/opt/bin/x").as_deref(), Some("/opt/bin"));
        assert_eq!(Posix.parent("/x").as_deref(), Some("/"));
        assert_eq!(Posix.parent("/"), None);
        assert_eq!(Posix.parent("x"), None);
        assert_eq!(Windows.parent("c:/bin/x.exe").as_deref(), Some("C:\\bin"));
        assert_eq!(Windows.parent("C:\\x.exe").as_deref(), Some("C:\\"));
        assert_eq!(
            Windows.parent("\\\\srv\\share\\x").as_deref(),
            Some("\\\\srv\\share")
        );
        assert_eq!(Windows.parent("\\\\srv\\share"), None);
        assert_eq!(Windows.parent("C:\\"), None);
    }

    #[test]
    fn a_windows_folder_holds_what_is_under_it_whatever_the_case_or_separator() {
        assert!(Windows.within("C:\\r\\a", "c:/R"));
        assert!(Windows.within("C:\\Users\\Dev", "C:\\users\\dev\\"));
        assert!(Windows.within("C:\\anything", "C:\\"));
        assert!(Windows.within("\\\\SRV\\Share\\a", "\\\\srv\\share"));
        assert!(!Windows.within("C:\\r2", "C:\\r"));
        assert!(!Windows.within("D:\\r", "C:\\r"));
        assert!(!Windows.within("C:\\r\\..\\x", "C:\\r"));
        assert!(!Windows.within("\\\\srv\\other\\a", "\\\\srv\\share"));
        assert!(!Windows.within("C:\\r", "\\\\srv\\share"));
        assert!(!Windows.within("r\\a", "C:\\r"));
    }
}
