//! POSIX paths as text, worked out lexically as Node's `path` does (`join`, `resolve`, `dirname`,
//! `basename`): the registry decides where a build goes and what a link leads to from strings the
//! file system adapter read, never by asking the file system itself (P1). Detection reads a
//! Windows machine's paths in the same form, with `/` and a drive's root (`C:/`).

use localixd_contracts::access::PathFlavor;

/// `rest` from the absolute `base` as `paths` writes a path (the install root is the machine's
/// own, `C:\…` on Windows): an absolute `rest` is itself, normalised; a relative one is under
/// `base`. None when `base` is not absolute there.
#[must_use]
pub fn resolve_as(paths: PathFlavor, base: &str, rest: &str) -> Option<String> {
    if paths.is_absolute(rest) {
        return paths.normal(rest);
    }
    paths.normal(&format!("{base}/{rest}"))
}

/// Whether `path` lies inside `folder` and is not the folder itself, by whole components as
/// `paths` compares them.
#[must_use]
pub fn strictly_inside(paths: PathFlavor, path: &str, folder: &str) -> bool {
    paths.within(path, folder) && !paths.within(folder, path)
}

/// How long the root `path` starts at is: `/`, or a drive's `C:/`; none for a relative path.
fn root_len(path: &str) -> Option<usize> {
    if path.starts_with('/') {
        return Some(1);
    }
    let bytes = path.as_bytes();
    let drive = bytes.len() >= 3
        && bytes.first().is_some_and(u8::is_ascii_alphabetic)
        && bytes.get(1..3) == Some(b":/".as_slice());
    drive.then_some(3)
}

/// Whether `path` is absolute (starts at `/`, or at a drive's root `C:/`).
#[must_use]
pub fn is_absolute(path: &str) -> bool {
    root_len(path).is_some()
}

/// `path` with `.` and `..` worked out and every run of slashes one, as Node's `normalize`
/// leaves an absolute path: `/` (or `C:/`) for the root, no slash at the end. A `..` at the root
/// stays at the root. A relative `path` is taken from `/`.
#[must_use]
pub fn normalize(path: &str) -> String {
    let at = root_len(path).unwrap_or(0);
    let (root, rest) = (
        path.get(..at).unwrap_or_default(),
        path.get(at..).unwrap_or_default(),
    );
    let mut parts: Vec<&str> = Vec::new();
    for part in rest.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            name => parts.push(name),
        }
    }
    let mut out = String::with_capacity(path.len().saturating_add(1));
    out.push_str(if root.is_empty() { "/" } else { root });
    out.push_str(&parts.join("/"));
    out
}

/// `rest` from `base`, as Node's `resolve(base, rest)` with an absolute `base`: an absolute
/// `rest` is itself, normalised; a relative one is under `base`.
#[must_use]
pub fn resolve(base: &str, rest: &str) -> String {
    if is_absolute(rest) {
        return normalize(rest);
    }
    let mut joined = String::with_capacity(base.len() + rest.len() + 1);
    joined.push_str(base);
    joined.push('/');
    joined.push_str(rest);
    normalize(&joined)
}

/// The folder a path is in, as Node's `dirname`: `/` for a name at the root, the path itself for
/// `/`; trailing slashes are not a name.
#[must_use]
pub fn dirname(path: &str) -> &str {
    let root = root_len(path).and_then(|at| path.get(..at));
    let trimmed = path.trim_end_matches('/');
    if trimmed.is_empty() {
        return if path.is_empty() { "." } else { "/" };
    }
    match trimmed.rfind('/') {
        // A name at a drive's root, or the root itself: the root.
        Some(at) if root.is_some_and(|root| at < root.len()) => root.unwrap_or("/"),
        None if root.is_some() => root.unwrap_or("/"),
        Some(0) => "/",
        Some(at) => trimmed
            .get(..at)
            .map_or("/", |folder| folder.trim_end_matches('/')),
        None => ".",
    }
}

/// The last name of a path, as Node's `basename`: trailing slashes are not a name.
#[must_use]
pub fn basename(path: &str) -> &str {
    let trimmed = path.trim_end_matches('/');
    trimmed
        .rfind('/')
        .and_then(|at| trimmed.get(at + 1..))
        .unwrap_or(trimmed)
}

/// Whether `path` is `folder` or lies inside it, comparing the texts (both as written).
#[must_use]
pub fn inside(path: &str, folder: &str) -> bool {
    if path == folder {
        return true;
    }
    if folder.ends_with('/') {
        return path.starts_with(folder);
    }
    path.strip_prefix(folder)
        .is_some_and(|rest| rest.starts_with('/'))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[expect(
        clippy::cognitive_complexity,
        reason = "over the limit when the lint came (2026-12-23); split when it next changes"
    )]
    fn works_out_paths_as_node_does() {
        assert_eq!(normalize("/a//b/./c/../d/"), "/a/b/d");
        assert_eq!(normalize("/../.."), "/");
        assert_eq!(
            resolve("/opt/x/1.0.0", "./bin/agent"),
            "/opt/x/1.0.0/bin/agent"
        );
        assert_eq!(resolve("/opt/x/1.0.0", "../../bin/sh"), "/opt/bin/sh");
        assert_eq!(resolve("/opt", "/etc/passwd"), "/etc/passwd");
        assert_eq!(dirname("/a/b/c"), "/a/b");
        assert_eq!(dirname("/a"), "/");
        assert_eq!(dirname("/"), "/");
        assert_eq!(dirname("a"), ".");
        assert_eq!(dirname("/a/b//"), "/a");
        assert_eq!(basename("./dist/example-agent"), "example-agent");
        assert_eq!(basename("agent/"), "agent");
        assert_eq!(basename("agent"), "agent");
        assert!(inside("/home/me/.lr/agents/x", "/home/me/.lr"));
        assert!(inside("/home/me/.lr", "/home/me/.lr"));
        assert!(!inside("/home/me/.lr-bin/x", "/home/me/.lr"));
        assert!(inside("/home/me/x", "/home/me/"));
    }

    #[test]
    fn a_windows_path_with_slashes_keeps_its_drive_as_its_root() {
        assert!(is_absolute("C:/Users/me") && !is_absolute("C:Users") && !is_absolute("me/x"));
        assert_eq!(normalize("C:/Users//me/./x/../npm/"), "C:/Users/me/npm");
        assert_eq!(normalize("C:/../.."), "C:/");
        assert_eq!(
            resolve("C:/npm", "node_modules/x/cli.js"),
            "C:/npm/node_modules/x/cli.js"
        );
        assert_eq!(resolve("C:/npm", "D:/x/../y"), "D:/y");
        assert_eq!(dirname("C:/npm/x.cmd"), "C:/npm");
        assert_eq!(dirname("C:/x.cmd"), "C:/");
        assert_eq!(dirname("C:/"), "C:/");
        assert_eq!(basename("C:/npm/x.cmd"), "x.cmd");
    }
}
