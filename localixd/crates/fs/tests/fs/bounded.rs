//! Reads bounded on the machine, and what harness detection may look at: a read that fails
//! answers its failure, one past its deadline is late, and the path asked again reads afresh; the
//! machine's files are listed, links followed, sizes and first bytes read, and a path that is not
//! there is unreadable. A change is waited for past its deadline.

use std::sync::mpsc;
use std::time::Duration;

use localixd_files::bounded::READ_DEADLINE;
use localixd_fs::view::{ViewEntry, ViewStat, head, list, real, stat};
use localixd_fs::{Error, bounded, to_end};

use localixd_os::{Native, PrivateFiles as _};

use super::Folder;

#[tokio::test]
async fn a_read_past_its_deadline_is_late_and_the_next_ask_reads_for_itself() {
    // A read that answers only when the test says, on the blocking pool as every read runs. The
    // deadline is short here (tokio's paused clock does not move while a blocking read runs); the
    // daemon's is `READ_DEADLINE`.
    let (release, held) = mpsc::sync_channel::<()>(1);
    let short = Duration::from_millis(50);
    let stuck = bounded(short, move || {
        held.recv().map_err(|_closed| Error::Late(Duration::ZERO))?;
        Ok("later")
    });
    assert!(matches!(stuck.await, Err(Error::Late(at)) if at == short));
    // The first read is still stuck on its thread; another ask is a read of its own.
    let again = bounded(READ_DEADLINE, || Ok("afresh")).await;
    assert_eq!(again.unwrap(), "afresh");
    release.send(()).unwrap();
}

#[tokio::test]
async fn a_read_that_fails_answers_its_failure_not_a_value() {
    let failed = bounded(READ_DEADLINE, || {
        Err::<(), _>(Error::Io {
            op: "read",
            path: "/x".into(),
            source: std::io::Error::from(std::io::ErrorKind::PermissionDenied),
        })
    })
    .await;
    assert!(matches!(failed, Err(Error::Io { op: "read", .. })));
    let answered = bounded(READ_DEADLINE, || Ok(1)).await.unwrap();
    assert_eq!(answered, 1);
}

/// A change past its deadline is told to stop and still waited for: nobody hears it is over while
/// it runs.
#[tokio::test]
async fn a_change_past_its_deadline_is_told_to_stop_and_answers_only_as_it_ends() {
    let (stopped, heard) = mpsc::sync_channel::<()>(1);
    let (release, held) = mpsc::sync_channel::<()>(1);
    let change = tokio::spawn(to_end(Duration::from_millis(10), move |stop| {
        while !stop.load(std::sync::atomic::Ordering::Acquire) {
            std::thread::yield_now();
        }
        stopped.send(()).unwrap();
        held.recv().unwrap();
        Ok("ended")
    }));
    tokio::task::spawn_blocking(move || heard.recv().unwrap())
        .await
        .unwrap();
    assert!(!change.is_finished(), "answered while it ran");
    release.send(()).unwrap();
    assert_eq!(change.await.unwrap().unwrap(), "ended");
}

#[test]
fn lists_follows_links_stats_and_reads_the_first_bytes() {
    // A program and a link to it, named as this system runs one (`tool.exe` on Windows).
    let (tool_name, link_name) = (program("tool"), program("link"));
    let root = Folder::new();
    std::fs::create_dir(root.at("folder")).unwrap();
    let tool = root.write(&tool_name, "#!/bin/sh\necho hi\n");
    Native::mark_executable(&tool).unwrap();
    root.write("notes.json", "{}");
    root.link(&link_name, std::path::Path::new(&tool_name));
    let mut listed = list(&root.path);
    listed.sort_by(|a, b| a.name.cmp(&b.name));
    let entry = |name: &str, link, file| ViewEntry {
        name: name.to_owned(),
        link,
        file,
    };
    assert_eq!(
        listed,
        [
            entry("folder", false, false),
            entry(&link_name, true, false),
            entry("notes.json", false, true),
            entry(&tool_name, false, true),
        ]
    );
    assert_eq!(real(&root.at(&link_name)), Some(root.at(&tool_name)));
    assert_eq!(
        stat(&root.at(&link_name)),
        Some(ViewStat {
            file: true,
            size: 18,
            executable: true
        })
    );
    assert_eq!(
        stat(&root.at("notes.json")).map(|s| s.executable),
        Some(false)
    );
    assert_eq!(head(&root.at(&tool_name), 9).as_deref(), Some("#!/bin/sh"));
}

/// The first name this system runs `command` by.
fn program(command: &str) -> String {
    Native::program_files(command).remove(0)
}

#[test]
fn a_path_that_is_not_there_is_unreadable() {
    let root = Folder::new();
    let missing = root.at("missing");
    assert_eq!(list(&missing), []);
    assert_eq!(real(&missing), None);
    assert_eq!(stat(&missing), None);
    assert_eq!(head(&missing, 8), None);
}
