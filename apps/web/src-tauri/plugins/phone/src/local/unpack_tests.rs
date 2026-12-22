//! Tests of the unpacking: archives made here in memory, unpacked into a scratch folder.

use std::fs;
use std::io;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

use flate2::Compression;
use flate2::write::GzEncoder;
use tar::{Builder, EntryType, Header};

use super::{inside, unpack};
use crate::local::scratch::Scratch;

/// One entry of an archive made for a test.
enum Made<'a> {
    File(&'a str, &'a [u8], u32),
    Dir(&'a str),
    Link(&'a str, &'a str),
    Hard(&'a str, &'a str),
}

/// A header whose path is written as given, even one a careful writer refuses (`..`, `/`).
fn raw_header(path: &str, kind: EntryType, size: u64, mode: u32) -> Header {
    let mut header = Header::new_gnu();
    header.set_entry_type(kind);
    header.set_size(size);
    header.set_mode(mode);
    let name = &mut header.as_old_mut().name;
    let bytes = path.as_bytes();
    name[..bytes.len()].copy_from_slice(bytes);
    header.set_cksum();
    header
}

fn archive(entries: &[Made<'_>]) -> io::Result<Vec<u8>> {
    let mut builder = Builder::new(GzEncoder::new(Vec::new(), Compression::fast()));
    for entry in entries {
        match *entry {
            Made::File(path, body, mode) => {
                let header = raw_header(path, EntryType::Regular, body.len() as u64, mode);
                builder.append(&header, body)?;
            }
            Made::Dir(path) => {
                builder.append(
                    &raw_header(path, EntryType::Directory, 0, 0o555),
                    io::empty(),
                )?;
            }
            Made::Link(path, to) | Made::Hard(path, to) => {
                let kind = if matches!(entry, Made::Link(..)) {
                    EntryType::Symlink
                } else {
                    EntryType::Link
                };
                let mut header = raw_header(path, kind, 0, 0o777);
                header.set_link_name(to)?;
                header.set_cksum();
                builder.append(&header, io::empty())?;
            }
        }
    }
    builder.into_inner()?.finish()
}

fn unpacked(entries: &[Made<'_>], strip: usize) -> io::Result<(Scratch, PathBuf)> {
    let scratch = Scratch::new("unpack")?;
    let into = scratch.path().join("root");
    let bytes = archive(entries)?;
    let mut last = 0;
    unpack(bytes.as_slice(), &into, strip, &mut |read| {
        last = read;
        Ok(())
    })?;
    assert!(last > 0, "progress was told");
    Ok((scratch, into))
}

#[test]
fn files_folders_and_links_land_as_written() -> io::Result<()> {
    let (_scratch, root) = unpacked(
        &[
            Made::Dir("usr/"),
            Made::Dir("usr/bin/"),
            Made::File("usr/bin/sh", b"#!", 0o755),
            Made::Link("bin", "usr/bin"),
            Made::Link("usr/bin/abs", "/usr/bin/sh"),
            Made::Hard("usr/bin/dash", "usr/bin/sh"),
        ],
        0,
    )?;
    assert_eq!(fs::read(root.join("usr/bin/sh"))?, b"#!");
    let mode = fs::metadata(root.join("usr/bin/sh"))?.permissions().mode();
    assert_eq!(mode & 0o777, 0o755);
    assert_eq!(fs::read_link(root.join("bin"))?, Path::new("usr/bin"));
    assert_eq!(
        fs::read_link(root.join("usr/bin/abs"))?,
        Path::new("/usr/bin/sh")
    );
    let dash = fs::symlink_metadata(root.join("usr/bin/dash"))?;
    assert!(dash.is_file(), "a hard link is a copy");
    assert_eq!(fs::read(root.join("usr/bin/dash"))?, b"#!");
    let usr = fs::metadata(root.join("usr"))?.permissions().mode();
    assert_eq!(usr & 0o700, 0o700, "folders stay writable by the app");
    Ok(())
}

#[test]
fn a_path_that_leaves_the_folder_is_refused() -> io::Result<()> {
    for evil in ["../evil", "a/../../evil", "/etc/evil"] {
        let refused = unpacked(&[Made::File(evil, b"x", 0o644)], 0);
        assert!(refused.is_err(), "{evil} was refused");
    }
    Ok(())
}

#[test]
fn an_entry_through_a_link_the_archive_made_is_refused() -> io::Result<()> {
    let scratch = Scratch::new("outside")?;
    let outside = scratch.path().display().to_string();
    let refused = unpacked(
        &[
            Made::Link("escape", &outside),
            Made::File("escape/owned", b"x", 0o644),
        ],
        0,
    );
    assert!(refused.is_err());
    assert!(
        !scratch.path().join("owned").exists(),
        "nothing was written outside"
    );
    Ok(())
}

#[test]
fn stripped_parts_are_taken_off_and_the_top_skipped() -> io::Result<()> {
    let (_scratch, root) = unpacked(
        &[
            Made::Dir("node-v1/"),
            Made::Dir("node-v1/bin/"),
            Made::File("node-v1/bin/node", b"elf", 0o755),
            Made::Link("node-v1/bin/npm", "../lib/npm-cli.js"),
        ],
        1,
    )?;
    assert_eq!(fs::read(root.join("bin/node"))?, b"elf");
    assert_eq!(
        fs::read_link(root.join("bin/npm"))?,
        Path::new("../lib/npm-cli.js")
    );
    assert!(!root.join("node-v1").exists());
    Ok(())
}

#[test]
fn unpacking_again_replaces_the_system_and_keeps_the_persons_files() -> io::Result<()> {
    let scratch = Scratch::new("again")?;
    let root = scratch.path().join("root");
    let first = archive(&[Made::Dir("etc/"), Made::File("etc/os", b"one", 0o644)])?;
    unpack(first.as_slice(), &root, 0, &mut |_| Ok(()))?;
    fs::create_dir_all(root.join("root"))?;
    fs::write(root.join("root/notes"), b"mine")?;
    fs::write(root.join("etc/os"), b"broken")?;
    let second = archive(&[
        Made::Dir("etc/"),
        Made::File("etc/os", b"two", 0o644),
        Made::Link("etc/link", "os"),
        Made::Link("etc/link", "os"),
    ])?;
    unpack(second.as_slice(), &root, 0, &mut |_| Ok(()))?;
    assert_eq!(fs::read(root.join("etc/os"))?, b"two");
    assert_eq!(fs::read(root.join("root/notes"))?, b"mine");
    Ok(())
}

#[test]
fn inside_reads_paths_part_by_part() -> io::Result<()> {
    assert_eq!(inside(Path::new("./a/b"), 0)?, Some(PathBuf::from("a/b")));
    assert_eq!(inside(Path::new("top/a"), 1)?, Some(PathBuf::from("a")));
    assert_eq!(inside(Path::new("top/"), 1)?, None);
    assert!(inside(Path::new("a/../b"), 0).is_err());
    Ok(())
}
