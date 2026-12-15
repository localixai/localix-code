//! Where a watch never looks: the folders the system guards with a question of its own
//! (`crate::os::GUARDED`, other apps' data on macOS). Events under them are still named (a name
//! from the system reads nothing), but nothing there is looked at, by a look into a folder moved
//! in or by a scan's descent, so the system never asks the person on the daemon's account.

use std::path::{Component, Path};

/// Whether `below`, a path under a watched root, lies in or under a guarded folder.
pub(super) fn guarded(below: &Path) -> bool {
    passes(below, crate::os::GUARDED)
}

/// Whether `path` is itself a guarded folder: its last names are one of the places' (a scan does
/// not descend into it).
pub(super) fn is_guarded(path: &Path) -> bool {
    ends(path, crate::os::GUARDED)
}

fn names(path: &Path) -> Vec<&str> {
    path.components()
        .filter_map(|part| match part {
            Component::Normal(name) => name.to_str(),
            Component::Prefix(_)
            | Component::RootDir
            | Component::CurDir
            | Component::ParentDir => None,
        })
        .collect()
}

fn passes(below: &Path, places: &[&[&str]]) -> bool {
    let names = names(below);
    places
        .iter()
        .any(|place| names.windows(place.len()).any(|run| run == *place))
}

fn ends(path: &Path, places: &[&[&str]]) -> bool {
    let names = names(path);
    places.iter().any(|place| names.ends_with(place))
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::{ends, passes};

    const PLACES: &[&[&str]] = &[&["Library", "Containers"], &["Library", "Group Containers"]];

    #[test]
    fn a_path_through_another_apps_container_is_guarded() {
        let calculator = Path::new("Library/Containers/com.apple.calculator/Data/x");
        assert!(passes(calculator, PLACES));
        assert!(passes(
            Path::new("Library/Group Containers/group.a/b"),
            PLACES
        ));
        assert!(passes(Path::new("Library/Containers"), PLACES));
    }

    #[test]
    fn a_persons_own_folders_are_not() {
        assert!(!passes(Path::new("src/Library/notes.md"), PLACES));
        assert!(!passes(Path::new("Containers/Library"), PLACES));
        assert!(!passes(Path::new("Library/Caches/x"), PLACES));
        assert!(!passes(Path::new(""), PLACES));
    }

    #[test]
    fn a_scan_stops_at_the_guarded_folder_itself() {
        assert!(ends(Path::new("/Users/ana/Library/Containers"), PLACES));
        assert!(ends(
            Path::new("/Users/ana/Library/Group Containers"),
            PLACES
        ));
        assert!(!ends(Path::new("/Users/ana/Library"), PLACES));
        assert!(!ends(
            Path::new("/Users/ana/Library/Containers/app"),
            PLACES
        ));
    }

    #[test]
    fn no_place_guards_nothing() {
        assert!(!passes(Path::new("Library/Containers/a"), &[]));
        assert!(!ends(Path::new("/a/Library/Containers"), &[]));
    }
}
