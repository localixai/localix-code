//! Paths kept inside a root: a link out of the root is refused, for a file and for a new file
//! under it, here over a modelled tree of links;
//! on a real tree with real links: `crates/fs/tests/fs/guard.rs`. And a property: no generated
//! path, `..` and links among its parts, resolves to a place outside the root (V1).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use localixd_contracts::access::PathFlavor;
use localixd_contracts::ext::files::FilesErrorKind;
use localixd_files::paths::{
    Refused, folder_of, in_git_folder, inside, joined, relative, resolve_inside,
};
use proptest::prelude::*;

const ROOT: &str = "/r";

/// A machine's links as a map from a path to where it points (absolute); the real path of a
/// path is found by following them segment by segment, as `realpath` does; `None` for a loop
/// of links (`ELOOP`).
fn real_of(links: &BTreeMap<PathBuf, PathBuf>, path: &Path) -> Option<PathBuf> {
    let mut out = PathBuf::from("/");
    for part in path.components().skip(1) {
        out.push(part);
        let mut hops = 0;
        while let Some(to) = links.get(&out) {
            out.clone_from(to);
            hops += 1;
            if hops > 16 {
                return None;
            }
        }
    }
    Some(out)
}

/// `None` when the machine could not say where the path leads (a loop).
fn resolve(
    links: &BTreeMap<PathBuf, PathBuf>,
    path: &str,
) -> Result<PathBuf, Option<FilesErrorKind>> {
    resolve_inside(Path::new(ROOT), path, |at| real_of(links, at).ok_or(()))
        .map(|resolved| resolved.named)
        .map_err(|refused| match refused {
            Refused::Kind(kind) => Some(kind),
            Refused::Read(()) => None,
        })
}

fn links() -> BTreeMap<PathBuf, PathBuf> {
    BTreeMap::from([
        (PathBuf::from("/r/out"), PathBuf::from("/outside")),
        (PathBuf::from("/r/leak"), PathBuf::from("/outside/secret")),
        (PathBuf::from("/r/in"), PathBuf::from("/r/a")),
    ])
}

#[test]
fn a_repositorys_own_folder_is_known_as_its_system_reads_the_name() {
    let is = |path: &str, flavor| in_git_folder(Path::new(path), flavor, |_| false);
    for flavor in [PathFlavor::Posix, PathFlavor::Windows] {
        for path in ["/r/.git", "/r/.git/config", "/r/a/.GIT/hooks/x", ".Git"] {
            assert!(is(path, flavor), "{path}");
        }
        for path in [
            "/r",
            "/r/.gitignore",
            "/r/.github/x",
            "/r/a.git/x",
            "/r/git",
        ] {
            assert!(!is(path, flavor), "{path}");
        }
    }
    // Names of files of their own elsewhere, the same folder on Windows.
    for path in ["/r/.git.", "/r/.git ./x", "/r/.git::$INDEX_ALLOCATION/x"] {
        assert!(is(path, PathFlavor::Windows), "{path}");
        assert!(!is(path, PathFlavor::Posix), "{path}");
    }
}

#[test]
fn a_git_folder_of_another_name_is_known_by_what_it_holds() {
    let is = |held: &[&str], path: &str| {
        let there = |at: &Path| held.iter().any(|held| Path::new(held) == at);
        in_git_folder(Path::new(path), PathFlavor::Posix, there)
    };
    let shared = ["/r/b/objects", "/r/b/refs"];
    for path in ["/r/b/config", "/r/b/worktrees/t/HEAD", "/r/b/objects/x"] {
        assert!(is(&shared, path), "{path}");
    }
    assert!(!is(&["/r/b/refs"], "/r/b/config"));
    assert!(is(&["/r/t/HEAD", "/r/t/commondir"], "/r/t/index"));
    // The folder itself is named as any other, and so is what is beside it.
    for path in ["/r/b", "/r/x", "/r/bb/config"] {
        assert!(!is(&shared, path), "{path}");
    }
    // The part that would make it one, or anything in it, however it is written.
    for path in ["/r/b/refs", "/r/b/refs/x", "/r/b/REFS", "/r/b/ref\u{17f}"] {
        assert!(is(&["/r/b/objects"], path), "{path}");
        assert!(!is(&["/r/b/HEAD", "/r/objects"], path), "{path}");
    }
    assert!(is(&["/r/b/refs"], "/r/b/objects"));
    assert!(is(&["/r/t/commondir"], "/r/t/head"));
    assert!(is(&["/r/t/HEAD"], "/r/t/commondir"));
}

#[test]
fn a_link_out_of_the_root_is_refused_for_a_file_and_for_a_new_file_under_it() {
    let links = links();
    assert_eq!(
        resolve(&links, "out/secret"),
        Err(Some(FilesErrorKind::Outside))
    );
    assert_eq!(resolve(&links, "leak"), Err(Some(FilesErrorKind::Outside)));
    assert_eq!(
        resolve(&links, "out/new/file"),
        Err(Some(FilesErrorKind::Outside))
    );
    assert_eq!(
        resolve(&links, "a/new/file"),
        Ok(PathBuf::from("/r/a/new/file"))
    );
    assert_eq!(resolve(&links, "in/x"), Ok(PathBuf::from("/r/in/x")));
    assert_eq!(resolve(&links, ""), Ok(PathBuf::from(ROOT)));
}

#[test]
fn segments_that_climb_out_are_refused_and_empty_ones_dropped() {
    let root = Path::new(ROOT);
    assert_eq!(joined(root, "a//./b"), Ok(PathBuf::from("/r/a/b")));
    assert_eq!(joined(root, "a/../b"), Ok(PathBuf::from("/r/b")));
    assert_eq!(joined(root, ".."), Err(FilesErrorKind::Outside));
    assert_eq!(joined(root, "a/../../r/x"), Err(FilesErrorKind::Outside));
    assert_eq!(joined(root, "a\0b"), Err(FilesErrorKind::Outside));
    // A name that starts with two dots is a name, not a way out of the root: segments are
    // compared whole.
    assert_eq!(joined(root, "..name"), Ok(PathBuf::from("/r/..name")));
    // Windows drive prefixes and backslashes are refused; Unix colons stay.
    assert_eq!(joined(root, "C:secret"), Err(FilesErrorKind::Outside));
    assert_eq!(joined(root, "a/d:secret"), Err(FilesErrorKind::Outside));
    assert_eq!(joined(root, r"a\b"), Err(FilesErrorKind::Outside));
    assert_eq!(
        joined(root, "2026-12-17T12:00:00.log"),
        Ok(PathBuf::from("/r/2026-12-17T12:00:00.log"))
    );
}

#[test]
fn inside_compares_whole_segments() {
    assert!(inside(Path::new("/r"), Path::new("/r")));
    assert!(inside(Path::new("/r/a"), Path::new("/r")));
    assert!(!inside(Path::new("/r2"), Path::new("/r")));
    assert!(!inside(Path::new("/r/../x"), Path::new("/r")));
}

#[test]
fn a_watched_path_is_said_relative_and_slashed() {
    let root = Path::new(ROOT);
    assert_eq!(
        relative(root, Path::new("/r/a/b.rs")).as_deref(),
        Some("a/b.rs")
    );
    assert_eq!(relative(root, Path::new("/r")).as_deref(), Some(""));
    assert_eq!(relative(root, Path::new("/elsewhere/x")), None);
    assert_eq!(folder_of("a/b/c.rs"), "a/b");
    assert_eq!(folder_of("c.rs"), "");
}

fn segment() -> impl Strategy<Value = String> {
    prop_oneof![
        prop::sample::select(vec![
            "..", ".", "", "a", "b", "out", "in", "loop", "r", "..x"
        ])
        .prop_map(str::to_owned),
        "[a-c]{1,3}",
    ]
}

/// Links anywhere under the root or beside it, pointing in, out, or at each other.
fn tree() -> impl Strategy<Value = BTreeMap<PathBuf, PathBuf>> {
    let from = prop::sample::select(vec!["/r/out", "/r/in", "/r/a/up", "/r/b", "/r/a/b/c"]);
    let to = prop::sample::select(vec![
        "/outside", "/r/a", "/", "/r", "/r/b/x", "/rr", "/r/a/b",
    ]);
    prop::collection::btree_map(
        from.prop_map(PathBuf::from),
        to.prop_map(PathBuf::from),
        0..4,
    )
}

proptest! {
    #![proptest_config(super::config(1024))]

    /// Whatever the path and the links: a path that resolves is under the root by its
    /// segments, and where it really leads is under the root too.
    #[test]
    fn no_path_resolves_outside_the_root(
        parts in prop::collection::vec(segment(), 0..8),
        links in tree(),
    ) {
        let path = parts.join("/");
        let root = Path::new(ROOT);
        if let Ok(resolved) = resolve(&links, &path) {
            prop_assert!(inside(&resolved, root), "{} by segments", resolved.display());
            let real = real_of(&links, &resolved).unwrap();
            prop_assert!(inside(&real, root), "{} leads to {}", path, real.display());
        }
    }
}
