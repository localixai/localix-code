//! What the app does inside a server's system stays inside it, whatever links stand there.

use std::fs;
use std::os::unix::fs::{MetadataExt as _, symlink};

use super::*;
use crate::local::scratch::Scratch;

const SECRET: &str = "the app's own";

/// A system `r` with an `etc`, and beside it a file and a folder of the app's own.
fn system(what: &str) -> io::Result<(Scratch, Inside)> {
    let scratch = Scratch::new(what)?;
    fs::create_dir_all(scratch.path().join("r/etc"))?;
    fs::create_dir(scratch.path().join("own"))?;
    fs::write(scratch.path().join("own/secret"), SECRET)?;
    let inside = Inside::open(&scratch.path().join("r"))?;
    Ok((scratch, inside))
}

fn why<T>(result: io::Result<T>) -> String {
    result
        .err()
        .map_or_else(String::new, |error| error.to_string())
}

#[test]
fn a_linked_file_is_never_read_and_a_written_one_takes_its_place() -> io::Result<()> {
    let (scratch, inside) = system("inside-file")?;
    let secret = scratch.path().join("own/secret");
    symlink(&secret, scratch.path().join("r/etc/group"))?;

    let said = why(inside.read("etc/group"));
    assert_eq!(said, "/etc/group is a link in this server");
    assert!(inside.copy("etc/group", "etc/copy").is_err());
    assert!(inside.rename("etc/group", "etc/copy").is_err());
    assert!(!scratch.path().join("r/etc/copy").exists());

    inside.replace("etc/group", b"root:x:0:\n")?;
    assert_eq!(inside.read("etc/group")?, "root:x:0:\n");
    assert_eq!(fs::read_to_string(&secret)?, SECRET);
    Ok(())
}

#[test]
fn a_linked_folder_is_refused_by_name_for_every_work() -> io::Result<()> {
    let (scratch, inside) = system("inside-folder")?;
    let own = scratch.path().join("own");
    symlink(&own, scratch.path().join("r/usr"))?;

    let refused = "/usr is a link or a file, not a folder in this server";
    assert_eq!(why(inside.read("usr/secret")), refused);
    assert_eq!(why(inside.replace("usr/secret", b"x")), refused);
    assert_eq!(why(inside.remove("usr/secret")), refused);
    assert_eq!(why(inside.link("x", "usr/new")), refused);
    assert_eq!(why(inside.make_folders("usr/local/bin")), refused);
    assert_eq!(why(inside.names("usr")), refused);
    inside.replace("etc/hosts", b"x")?;
    assert_eq!(why(inside.rename("etc/hosts", "usr/hosts")), refused);
    let held: Vec<_> = fs::read_dir(&own)?.filter_map(Result::ok).collect();
    assert_eq!(held.len(), 1, "nothing was made there");
    assert_eq!(fs::read_to_string(own.join("secret"))?, SECRET);
    Ok(())
}

#[test]
fn a_name_that_climbs_or_is_absolute_is_refused() -> io::Result<()> {
    let (scratch, inside) = system("inside-climb")?;
    let whole = scratch.path().join("own/secret");
    for name in ["../own/secret", "etc/../../own/secret", ".."] {
        assert!(inside.read(name).is_err(), "{name}");
        assert!(inside.replace(name, b"x").is_err(), "{name}");
    }
    assert!(inside.read(&whole.to_string_lossy()).is_err());
    assert_eq!(fs::read_to_string(whole)?, SECRET);
    Ok(())
}

#[test]
fn what_is_not_a_regular_file_is_not_read() -> io::Result<()> {
    let (scratch, inside) = system("inside-kind")?;
    inside.make_folders("var/folder")?;
    assert!(inside.read("var/folder").is_err(), "a folder");
    // Nobody writes to the pipe: reading it as a file would wait for good.
    let pipe = scratch.path().join("r/var/pipe");
    let made = std::process::Command::new("mkfifo").arg(&pipe).status()?;
    assert!(made.success());
    assert!(inside.read("var/pipe").is_err(), "a pipe");
    assert!(
        inside
            .read("etc/none")
            .is_err_and(|error| error.kind() == io::ErrorKind::NotFound),
        "one that is not there says so"
    );
    Ok(())
}

#[test]
fn an_ordinary_system_is_worked_on_as_before() -> io::Result<()> {
    let (scratch, inside) = system("inside-plain")?;
    inside.make_folders("usr/local/bin")?;
    inside.make_folders("usr/local/bin")?;
    let mut program = inside.create("usr/local/bin/localixd")?;
    program.write_all(b"one")?;
    program.set_permissions(Permissions::from_mode(0o755))?;
    inside.copy("usr/local/bin/localixd", "usr/local/bin/kept")?;
    let kept = fs::metadata(scratch.path().join("r/usr/local/bin/kept"))?;
    assert_eq!(kept.mode() & 0o777, 0o755);
    inside.replace("usr/local/bin/localixd", b"two")?;
    inside.rename("usr/local/bin/kept", "usr/local/bin/localixd")?;
    assert_eq!(inside.read("usr/local/bin/localixd")?, "one");
    inside.link("localixd", "usr/local/bin/open")?;
    inside.link("localixd", "usr/local/bin/open")?;
    let mut names = inside.names("usr/local/bin")?;
    names.sort();
    assert_eq!(names, ["localixd", "open"]);
    inside.remove("usr/local/bin/open")?;
    inside.remove("usr/local/bin/open")?;
    assert_eq!(inside.names("usr/local/bin")?, ["localixd"]);
    Ok(())
}

#[test]
fn a_folder_of_the_apps_takes_the_place_of_a_link() -> io::Result<()> {
    let (scratch, _inside) = system("inside-own")?;
    let shm = scratch.path().join("shm");
    own_folder(&shm)?;
    fs::write(shm.join("kept"), "x")?;
    own_folder(&shm)?;
    assert!(
        shm.join("kept").exists(),
        "one that stands is left as it is"
    );
    fs::remove_dir_all(&shm)?;
    symlink(scratch.path().join("own"), &shm)?;
    own_folder(&shm)?;
    assert!(fs::symlink_metadata(&shm)?.is_dir());
    assert!(!shm.join("secret").exists());
    assert_eq!(
        fs::read_to_string(scratch.path().join("own/secret"))?,
        SECRET
    );
    Ok(())
}
