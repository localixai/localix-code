//! A build's archive as the adapter reads it: a tar plain, gzipped or bzipped lists the same
//! members, kinds and link targets; a listing stops one member past its bounds; an unpack makes
//! the links last and refuses a member over its bytes.

use std::io::Write as _;

use localixd_contracts::archive::{Member, MemberKind};
use localixd_fs::archive::{Bounds, Packing, members, unpack};

const WIDE: Bounds = Bounds {
    entries: 100,
    bytes: 1 << 20,
};

/// A tar of a folder, a file and a link to it, written by the `tar` crate (GNU headers).
fn tar() -> Vec<u8> {
    let mut builder = tar::Builder::new(Vec::new());
    let mut folder = tar::Header::new_gnu();
    folder.set_entry_type(tar::EntryType::Directory);
    folder.set_mode(0o755);
    folder.set_size(0);
    builder.append_data(&mut folder, "bin/", &[][..]).unwrap();
    let mut file = tar::Header::new_gnu();
    file.set_mode(0o755);
    file.set_size(5);
    builder
        .append_data(&mut file, "bin/agent", &b"hello"[..])
        .unwrap();
    let mut link = tar::Header::new_gnu();
    link.set_entry_type(tar::EntryType::Symlink);
    link.set_size(0);
    builder
        .append_link(&mut link, "bin/alias", "agent")
        .unwrap();
    builder.into_inner().unwrap()
}

fn gzipped(bytes: &[u8]) -> Vec<u8> {
    let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
    encoder.write_all(bytes).unwrap();
    encoder.finish().unwrap()
}

fn bzipped(bytes: &[u8]) -> Vec<u8> {
    let mut encoder = bzip2::write::BzEncoder::new(Vec::new(), bzip2::Compression::fast());
    encoder.write_all(bytes).unwrap();
    encoder.finish().unwrap()
}

fn member(name: &str, kind: MemberKind) -> Member {
    Member {
        name: name.to_owned(),
        kind,
    }
}

#[test]
fn a_tar_plain_gzipped_or_bzipped_lists_its_members_kinds_and_links() {
    let dir = tempfile::tempdir().unwrap();
    let expected = vec![
        member("bin/", MemberKind::Folder),
        member("bin/agent", MemberKind::File { bytes: 5 }),
        member(
            "bin/alias",
            MemberKind::Link {
                target: "agent".to_owned(),
            },
        ),
    ];
    for (name, bytes) in [
        ("plain", tar()),
        ("gz", gzipped(&tar())),
        ("bz2", bzipped(&tar())),
    ] {
        let file = dir.path().join(name);
        std::fs::write(&file, bytes).unwrap();
        assert_eq!(
            members(Packing::Tar, &file, WIDE).unwrap(),
            expected,
            "{name}"
        );
        let few = Bounds {
            entries: 1,
            bytes: 1 << 20,
        };
        assert_eq!(
            members(Packing::Tar, &file, few).unwrap().len(),
            2,
            "{name}"
        );
        let out = dir.path().join(format!("{name}-out"));
        std::fs::create_dir(&out).unwrap();
        unpack(Packing::Tar, &file, &out, WIDE).unwrap();
        assert_eq!(std::fs::read(out.join("bin/alias")).unwrap(), b"hello");
        let small = Bounds {
            entries: 100,
            bytes: 4,
        };
        let again = dir.path().join(format!("{name}-small"));
        std::fs::create_dir(&again).unwrap();
        let refused = unpack(Packing::Tar, &file, &again, small).unwrap_err();
        assert!(
            refused.to_string().contains("more than 4 bytes"),
            "{refused}"
        );
    }
}

#[test]
fn what_is_not_an_archive_is_unreadable() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("junk");
    std::fs::write(&file, b"PK\x03\x04 not a zip at all").unwrap();
    let said = members(Packing::Zip, &file, WIDE).unwrap_err().to_string();
    assert!(said.contains("cannot be read"), "{said}");
}

#[test]
fn a_name_larger_than_the_bounds_allow_is_refused_before_it_is_read_whole() {
    let dir = tempfile::tempdir().unwrap();
    let mut builder = tar::Builder::new(Vec::new());
    let mut file = tar::Header::new_gnu();
    file.set_size(0);
    // A long name travels in an extension the reader keeps in memory: 256 KiB of one.
    let long = format!("bin/{}", "a/".repeat(128 * 1024));
    builder
        .append_data(&mut file, format!("{long}x"), &[][..])
        .unwrap();
    let file = dir.path().join("long.tar");
    std::fs::write(&file, builder.into_inner().unwrap()).unwrap();
    let small = Bounds {
        entries: 4,
        bytes: 1024,
    };
    let said = members(Packing::Tar, &file, small).unwrap_err().to_string();
    assert!(said.contains("more than 1024 bytes"), "{said}");
}

#[test]
fn drive_like_member_after_dot_slash_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let mut builder = tar::Builder::new(Vec::new());
    let mut header = tar::Header::new_gnu();
    header.set_size(4);
    builder
        .append_data(&mut header, "./C:/evil", &b"nope"[..])
        .unwrap();
    let file = dir.path().join("drive.tar");
    std::fs::write(&file, builder.into_inner().unwrap()).unwrap();
    let out = dir.path().join("out");
    std::fs::create_dir(&out).unwrap();
    let err = unpack(Packing::Tar, &file, &out, WIDE).unwrap_err();
    assert!(err.to_string().contains("outside its folder"), "{err}");
}
