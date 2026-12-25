//! A `serve` started through a link to its program (an install keeps `~/.local/bin/localixd` as a
//! link to the version it put beside it) retires when the link is pointed at another file, and
//! one started from a plain file retires when a link takes that file's place
//! (`crate::watch::BinaryFollow`): the update's own way to end an old `serve`, before any `acp`
//! has to.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use localixd_conformance::Home;
use tokio::io::{AsyncBufReadExt as _, BufReader, Lines};
use tokio::process::{Child, ChildStdout};

use crate::fixture::{Stopper, WITHIN, localixd_at};

/// How many times a case points the link again, and how long it waits each time: the machine's
/// watch arms a moment after `serve` asks for it, and a change before that is not heard.
const TRIES: u32 = 10;
const RETIRED_WITHIN: Duration = Duration::from_secs(2);

/// A file of the program at `to`: a hard link to the one cargo built where the system allows
/// one (no copy of its bytes), else a copy.
fn place(to: &Path) {
    let built = Path::new(env!("CARGO_BIN_EXE_localixd"));
    if std::fs::hard_link(built, to).is_err() {
        std::fs::copy(built, to).unwrap();
    }
}

/// Points the link at `path` to `target` in one step, as an install does: a new link renamed
/// over the old name.
fn point(path: &Path, target: &Path) {
    let next = path.with_extension("next");
    std::os::unix::fs::symlink(target, &next).unwrap();
    std::fs::rename(&next, path).unwrap();
}

/// `serve` run from `program`, once it says it listens.
async fn serving(program: &Path, home: &Home) -> Child {
    serving_said(program, home).await.0
}

/// The same, with what it says from then on.
async fn serving_said(program: &Path, home: &Home) -> (Child, Lines<BufReader<ChildStdout>>) {
    let mut child = localixd_at(program, home, &["serve"])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
    let said = tokio::time::timeout(WITHIN, lines.next_line()).await;
    let said = said.unwrap().unwrap().unwrap_or_default();
    assert!(said.starts_with("localixd: serving on "), "{said}");
    (child, lines)
}

/// Points `path` at a new file of the program until `serve` ends; whether it did.
async fn retires_when_pointed_again(serve: &mut Child, path: &Path) -> bool {
    for tried in 0..TRIES {
        let target: PathBuf = path.with_file_name(format!("localixd-next-{tried}"));
        place(&target);
        point(path, &target);
        if let Ok(ended) = tokio::time::timeout(RETIRED_WITHIN, serve.wait()).await {
            return ended.unwrap().success();
        }
    }
    false
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_serve_started_through_a_link_retires_when_the_link_points_elsewhere() {
    let home = Home::new();
    let _serve = Stopper(&home);
    let first = home.bin().join("localixd-first");
    place(&first);
    let link = home.bin().join("localixd");
    std::os::unix::fs::symlink(&first, &link).unwrap();
    let mut serve = serving(&link, &home).await;
    assert!(retires_when_pointed_again(&mut serve, &link).await);
    assert!(!home.path().join("daemon.sock").exists());
}

/// With remote access on the devices that reach it start nothing here: it runs the new file itself.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_serve_with_remote_access_on_goes_on_as_the_file_the_link_points_to() {
    let home = Home::new();
    let _serve = Stopper(&home);
    std::fs::write(home.path().join("remote.json"), "{\"on\":true}\n").unwrap();
    let first = home.bin().join("localixd-first");
    place(&first);
    let link = home.bin().join("localixd");
    std::os::unix::fs::symlink(&first, &link).unwrap();
    let (mut serve, mut lines) = serving_said(&link, &home).await;
    let mut again = None;
    for tried in 0..TRIES {
        let target = link.with_file_name(format!("localixd-next-{tried}"));
        place(&target);
        point(&link, &target);
        if let Ok(line) = tokio::time::timeout(RETIRED_WITHIN, lines.next_line()).await {
            again = line.unwrap();
            break;
        }
    }
    let again = again.expect("it said it serves again");
    assert!(again.starts_with("localixd: serving on "), "{again}");
    assert!(serve.try_wait().unwrap().is_none(), "the same process");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_serve_started_from_a_file_retires_when_a_link_takes_its_place() {
    let home = Home::new();
    let _serve = Stopper(&home);
    let program = home.bin().join("localixd");
    place(&program);
    let mut serve = serving(&program, &home).await;
    assert!(retires_when_pointed_again(&mut serve, &program).await);
    assert!(!home.path().join("daemon.sock").exists());
}
