//! Who may use a file that a copy or a write makes: its group's people are the same ones, or may do
//! no more than anyone may.

use std::fs::{Metadata, Permissions, metadata, set_permissions, write};
use std::os::unix::fs::{MetadataExt as _, PermissionsExt as _, chown};
use std::path::Path;

use localixd_fs::entries::copy_entry;
use localixd_fs::write::replace;

use super::Folder;

fn mode(meta: &Metadata) -> u32 {
    meta.mode() & 0o777
}

/// The groups this user is in.
fn groups() -> Vec<u32> {
    let said = std::process::Command::new("id").arg("-G").output().unwrap();
    let said = String::from_utf8(said.stdout).unwrap();
    said.split_whitespace()
        .map(|group| group.parse().unwrap())
        .collect()
}

/// `file` copied beside itself and then written over, each with the group and mode it has then.
fn copied_and_written(folder: &Folder, file: &Path) -> [(u32, u32); 2] {
    let copy = folder.at("copy");
    copy_entry(&folder.path, file, &copy).unwrap();
    let copied = metadata(&copy).unwrap();
    let base = localixd_fs::tree::read(file, 0, 0).unwrap().hash;
    replace(file, b"new", Some(&base)).unwrap();
    let written = metadata(file).unwrap();
    std::fs::remove_file(copy).unwrap();
    [copied, written].map(|meta| (meta.gid(), mode(&meta)))
}

#[test]
fn a_copy_and_a_written_file_keep_the_group_with_what_it_may_do() {
    let folder = Folder::new();
    for group in groups().into_iter().take(4) {
        for access in [0o640, 0o664, 0o600] {
            let file = folder.at("file");
            write(&file, "old").unwrap();
            chown(&file, None, Some(group)).unwrap();
            set_permissions(&file, Permissions::from_mode(access)).unwrap();
            let kept = (group, access);
            assert_eq!(
                copied_and_written(&folder, &file),
                [kept, kept],
                "{access:o}"
            );
        }
    }
}

/// On macOS a new file is of its folder's group, so a file in `/private/tmp` is of one its owner
/// may be no member of, and cannot give to a copy.
#[cfg(target_os = "macos")]
#[test]
fn a_copy_that_cannot_keep_the_group_gives_another_no_more_than_anyone_has() {
    let theirs = tempfile::tempdir_in("/private/tmp").unwrap();
    let folder = Folder::new();
    let of = metadata(theirs.path()).unwrap().gid();
    let ours = metadata(&folder.path).unwrap().gid();
    assert!(
        !groups().contains(&of) && of != ours,
        "run by a member of {of}"
    );
    for (access, left) in [
        // Whoever was in the group is anyone now, and may do no more than before.
        (0o604, 0o600),
        (0o647, 0o644),
        (0o640, 0o600),
        (0o664, 0o644),
        (0o755, 0o755),
        (0o600, 0o600),
    ] {
        let file = theirs.path().join("file");
        write(&file, "old").unwrap();
        set_permissions(&file, Permissions::from_mode(access)).unwrap();
        let copy = folder.at("copy");
        copy_entry(Path::new("/"), &file, &copy).unwrap();
        let copied = metadata(&copy).unwrap();
        assert_eq!((copied.gid(), mode(&copied)), (ours, left), "{access:o}");
        std::fs::remove_file(copy).unwrap();
    }
}
