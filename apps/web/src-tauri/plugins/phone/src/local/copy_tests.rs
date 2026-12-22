//! Tests of copying a prepared system into a server.

use std::fs;
use std::io;
use std::os::unix::fs::{MetadataExt, PermissionsExt, symlink};
use std::path::Path;

use super::*;
use crate::local::scratch::Scratch;

fn mode_of(path: &Path) -> io::Result<u32> {
    Ok(fs::symlink_metadata(path)?.permissions().mode() & 0o7777)
}

/// A small system: folders with their modes, a program, a read-only file, links relative,
/// absolute inside the system, and absolute by the source's place on the phone.
fn system(root: &Path) -> io::Result<()> {
    fs::create_dir_all(root.join("usr/bin"))?;
    fs::create_dir_all(root.join("usr/lib/git-core"))?;
    fs::create_dir_all(root.join("tmp"))?;
    fs::set_permissions(root.join("tmp"), fs::Permissions::from_mode(0o1777))?;
    fs::write(root.join("usr/bin/git"), vec![7u8; 10_000])?;
    fs::set_permissions(root.join("usr/bin/git"), fs::Permissions::from_mode(0o755))?;
    fs::write(root.join("usr/lib/os-release"), b"noble")?;
    fs::set_permissions(
        root.join("usr/lib/os-release"),
        fs::Permissions::from_mode(0o444),
    )?;
    symlink("usr/bin", root.join("bin"))?;
    symlink("/usr/lib/os-release", root.join("usr/lib/abs"))?;
    let l2s = root.join("usr/lib/git-core/.l2s.git0001");
    fs::write(&l2s, b"git")?;
    symlink(&l2s, root.join("usr/lib/git-core/git-add"))?;
    Ok(())
}

fn copied(from: &Path, to: &Path) -> io::Result<u64> {
    let survey = survey(from)?;
    let mut last = 0;
    copy(from, to, &survey, 4, &mut |bytes| {
        assert!(bytes >= last, "the bytes only grow");
        last = bytes;
        Ok(())
    })?;
    assert_eq!(last, survey.bytes, "the progress ends at the whole");
    Ok(last)
}

#[test]
fn a_copy_keeps_files_modes_and_links() -> io::Result<()> {
    let scratch = Scratch::new("copy")?;
    let (from, to) = (scratch.path().join("b/r"), scratch.path().join("s/x/r"));
    system(&from)?;
    let bytes = copied(&from, &to)?;
    assert_eq!(bytes, 10_000 + 5 + 3);
    assert_eq!(fs::read(to.join("usr/bin/git"))?, vec![7u8; 10_000]);
    assert_eq!(mode_of(&to.join("usr/bin/git"))?, 0o755);
    assert_eq!(mode_of(&to.join("usr/lib/os-release"))?, 0o444);
    assert_eq!(mode_of(&to.join("tmp"))?, 0o1777);
    assert_eq!(fs::read_link(to.join("bin"))?, Path::new("usr/bin"));
    assert_eq!(
        fs::read_link(to.join("usr/lib/abs"))?,
        Path::new("/usr/lib/os-release"),
        "a link inside the system is kept as written"
    );
    assert_eq!(
        fs::read_link(to.join("usr/lib/git-core/git-add"))?,
        to.join("usr/lib/git-core/.l2s.git0001"),
        "a link by the source's place points into the copy"
    );
    assert_ne!(
        fs::metadata(to.join("usr/bin/git"))?.ino(),
        fs::metadata(from.join("usr/bin/git"))?.ino(),
        "no file is shared with the source"
    );
    Ok(())
}

#[test]
fn copying_again_replaces_the_system_and_keeps_a_persons_files() -> io::Result<()> {
    let scratch = Scratch::new("copy-again")?;
    let (from, to) = (scratch.path().join("b/r"), scratch.path().join("s/x/r"));
    system(&from)?;
    copied(&from, &to)?;
    fs::write(to.join("usr/bin/git"), b"broken")?;
    fs::create_dir_all(to.join("root/project"))?;
    fs::write(to.join("root/project/notes"), b"mine")?;
    fs::remove_file(to.join("bin"))?;
    fs::create_dir_all(to.join("bin"))?;
    copied(&from, &to)?;
    assert_eq!(fs::read(to.join("usr/bin/git"))?, vec![7u8; 10_000]);
    assert_eq!(fs::read(to.join("root/project/notes"))?, b"mine");
    assert_eq!(fs::read_link(to.join("bin"))?, Path::new("usr/bin"));
    assert_eq!(fs::read(to.join("usr/lib/os-release"))?, b"noble");
    Ok(())
}

#[test]
fn one_file_by_two_names_stays_one_where_links_are_allowed() -> io::Result<()> {
    let scratch = Scratch::new("copy-links")?;
    let (from, to) = (scratch.path().join("b/r"), scratch.path().join("s/x/r"));
    fs::create_dir_all(&from)?;
    fs::write(from.join("a"), b"same")?;
    fs::hard_link(from.join("a"), from.join("b"))?;
    let bytes = copied(&from, &to)?;
    assert_eq!(bytes, 4, "the file is counted once");
    assert_eq!(fs::read(to.join("b"))?, b"same");
    assert_eq!(
        fs::metadata(to.join("a"))?.ino(),
        fs::metadata(to.join("b"))?.ino()
    );
    Ok(())
}

#[test]
fn a_failure_names_the_file() -> io::Result<()> {
    let scratch = Scratch::new("copy-fail")?;
    let (from, to) = (scratch.path().join("b/r"), scratch.path().join("s/x/r"));
    system(&from)?;
    let survey = survey(&from)?;
    fs::remove_file(from.join("usr/bin/git"))?;
    let error = copy(&from, &to, &survey, 2, &mut |_| Ok(()))
        .err()
        .map(|e| e.to_string())
        .unwrap_or_default();
    assert!(error.contains("usr/bin/git"), "{error}");
    Ok(())
}

#[test]
fn retargeting_moves_only_paths_into_the_source() {
    let (from, to) = (Path::new("/d/b/k/r"), Path::new("/d/s/x/r"));
    assert_eq!(
        retarget(Path::new("/d/b/k/r/usr/.l2s.a"), from, to),
        Path::new("/d/s/x/r/usr/.l2s.a")
    );
    assert_eq!(
        retarget(Path::new("/usr/bin/a"), from, to),
        Path::new("/usr/bin/a")
    );
    assert_eq!(
        retarget(Path::new("../lib/a"), from, to),
        Path::new("../lib/a")
    );
    assert_eq!(
        retarget(Path::new("/d/b/k/rx/a"), from, to),
        Path::new("/d/b/k/rx/a"),
        "a sibling folder with the same start is not the source"
    );
}

/// The phone writes one folder by two names (`/data/user/0` is a link to `/data/data`): proot's
/// links name the real place while the copy is given the other.
fn two_names(scratch: &Scratch) -> io::Result<(std::path::PathBuf, std::path::PathBuf)> {
    let real = scratch.path().join("data");
    fs::create_dir_all(real.join("b/k/r/usr/bin"))?;
    symlink(&real, scratch.path().join("user0"))?;
    let real = fs::canonicalize(&real)?;
    let l2s = real.join("b/k/r/usr/bin/.l2s.unzip0001");
    fs::write(&l2s, b"unzip")?;
    symlink(&l2s, real.join("b/k/r/usr/bin/unzip"))?;
    Ok((real, scratch.path().join("user0")))
}

#[test]
fn a_link_into_the_source_by_its_other_name_moves_into_the_copy() -> io::Result<()> {
    let scratch = Scratch::new("copy-two-names")?;
    let (real, alias) = two_names(&scratch)?;
    copied(&alias.join("b/k/r"), &alias.join("s/x/r"))?;
    let target = fs::read_link(alias.join("s/x/r/usr/bin/unzip"))?;
    assert!(
        fs::canonicalize(&target)?.starts_with(real.join("s/x/r")),
        "{target:?} stays in the copy"
    );
    assert_eq!(fs::read(alias.join("s/x/r/usr/bin/unzip"))?, b"unzip");
    Ok(())
}

#[test]
fn a_server_copied_before_takes_its_links_back_from_the_prepared_system() -> io::Result<()> {
    let scratch = Scratch::new("copy-relink")?;
    let (real, alias) = two_names(&scratch)?;
    let server = real.join("s/x/r/usr/bin");
    fs::create_dir_all(&server)?;
    fs::write(server.join(".l2s.unzip0001"), b"unzip")?;
    symlink(
        real.join("b/k/r/usr/bin/.l2s.unzip0001"),
        server.join("unzip"),
    )?;
    symlink("../lib/a", server.join("relative"))?;
    symlink("/usr/bin/env", server.join("absolute"))?;
    assert_eq!(relink(&alias.join("s/x/r"), &alias.join("b"))?, 1);
    let unzip = fs::read_link(server.join("unzip"))?;
    assert!(
        fs::canonicalize(&unzip)?.starts_with(real.join("s/x/r")),
        "{unzip:?}"
    );
    assert_eq!(
        fs::read_link(server.join("relative"))?,
        Path::new("../lib/a")
    );
    assert_eq!(
        fs::read_link(server.join("absolute"))?,
        Path::new("/usr/bin/env")
    );
    assert_eq!(
        relink(&alias.join("s/x/r"), &alias.join("b"))?,
        0,
        "once is enough"
    );
    Ok(())
}
