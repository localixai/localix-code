//! The pipe to localixd: only JSON passes, one message a line, both ways, what was read at once
//! goes on at once, a writer that is not read never holds the sender, and the child ends with it.

use super::*;
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, sync_channel};
use std::time::{Duration, Instant};

#[test]
fn only_json_passes_and_on_one_line() {
    assert_eq!(checked(""), None);
    assert_eq!(checked("alert(1)"), None);
    assert_eq!(checked("{\"a\":1} alert(1)"), None);
    assert_eq!(checked(" {\"a\":\n 1} ").as_deref(), Some("{\"a\":1}"));
    // A message on one line goes as it was written, not read and written again.
    assert_eq!(checked(" {\"b\": 2} ").as_deref(), Some("{\"b\": 2}"));
}

#[test]
fn the_lines_read_at_once_are_one_batch_as_they_were_written() {
    let mut lines = Lines::new(64);
    assert_eq!(
        lines.feed(b"{\"a\": 1}\nnot json\n{\"b\":2}\n{\"c\""),
        ["{\"a\": 1}", "{\"b\":2}"]
    );
    assert_eq!(lines.feed(b":3}\r\n"), ["{\"c\":3}"]);
    assert!(lines.feed(b"{\"d\":4}").is_empty());
    assert_eq!(lines.end().as_deref(), Some("{\"d\":4}"));
}

#[test]
fn bytes_that_are_no_text_are_read_past() {
    let mut lines = Lines::new(64);
    assert_eq!(
        lines.feed(b"\xff\xfe{\"a\":1}\n{\"s\":\"\xff\"}\n{\"b\":2}\n"),
        ["{\"s\":\"\u{fffd}\"}", "{\"b\":2}"]
    );
}

#[test]
fn a_line_past_the_most_is_dropped_whole_and_the_next_one_read() {
    let mut lines = Lines::new(16);
    assert!(lines.feed(b"{\"long\":\"0123456789").is_empty());
    assert!(lines.feed(b"0123456789\"}").is_empty());
    assert_eq!(lines.feed(b"\n{\"a\":1}\n"), ["{\"a\":1}"]);
    assert_eq!(
        lines.feed(b"{\"long\":\"0123456789\"}\n{\"b\":2}\n"),
        ["{\"b\":2}"]
    );
}

/// A program in a folder of its own: `script` as `fake-localixd`, which is told `acp`.
struct Fake {
    dir: PathBuf,
    program: PathBuf,
}

impl Fake {
    fn new(name: &str, script: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("acpui-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let program = dir.join("fake-localixd");
        std::fs::write(
            &program,
            format!("#!/bin/sh\n[ \"$1\" = acp ] || exit 3\n{script}"),
        )
        .unwrap();
        let mut perms = std::fs::metadata(&program).unwrap().permissions();
        std::os::unix::fs::PermissionsExt::set_mode(&mut perms, 0o755);
        std::fs::set_permissions(&program, perms).unwrap();
        Self { dir, program }
    }

    fn start(&self, path: Option<&OsStr>) -> (Pipe, Receiver<Said>) {
        let (tx, rx) = sync_channel(64);
        let pipe = Pipe::start(self.program.as_os_str(), &self.dir, path, move |said| {
            let _ = tx.send(said);
        })
        .unwrap();
        (pipe, rx)
    }
}

impl Drop for Fake {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn next(rx: &Receiver<Said>) -> Said {
    rx.recv_timeout(Duration::from_secs(5)).unwrap()
}

#[test]
fn a_message_goes_out_and_comes_back() {
    let fake = Fake::new("echo", "echo 'not json'\nexec cat\n");
    let (agent, rx) = fake.start(None);
    agent.send("{\"jsonrpc\":\"2.0\",\"id\":1}").unwrap();
    assert!(agent.send("nope").is_err());
    assert_eq!(
        next(&rx),
        Said::Messages(vec!["{\"jsonrpc\":\"2.0\",\"id\":1}".to_owned()])
    );
    drop(agent);
    assert_eq!(next(&rx), Said::Closed { clean: false });
}

/// localixd runs on the login shell's `PATH` the app learnt: the agents it starts (codex, gemini…)
/// are found where the person's shell finds them, not on the app's system-only `PATH`.
#[test]
fn localixd_runs_on_the_path_it_is_given() {
    let fake = Fake::new(
        "path",
        "printf '{\"path\":\"%s\"}\\n' \"$PATH\"\nexec /bin/cat\n",
    );
    let path = std::ffi::OsString::from("/opt/agents/bin:/usr/bin:/bin");
    let (_agent, rx) = fake.start(Some(path.as_os_str()));
    assert_eq!(
        next(&rx),
        Said::Messages(vec![
            "{\"path\":\"/opt/agents/bin:/usr/bin:/bin\"}".to_owned()
        ])
    );
}

/// Output that is no text does not end the reading: what follows is read, and the child goes on.
#[test]
fn output_that_is_no_text_is_read_past() {
    let fake = Fake::new(
        "bytes",
        "printf '\\377\\376\\n{\"b\":2}\\n'\nexec /bin/cat\n",
    );
    let (agent, rx) = fake.start(None);
    assert_eq!(next(&rx), Said::Messages(vec!["{\"b\":2}".to_owned()]));
    agent.send("{\"c\":3}").unwrap();
    assert_eq!(next(&rx), Said::Messages(vec!["{\"c\":3}".to_owned()]));
}

/// How the child ended is told: 0 is an end on purpose (its daemon retired after an update, or
/// was stopped), which the chat links again after at once; any other is a failure. Either way it
/// is reaped.
#[test]
fn how_the_child_ended_is_told_and_it_is_reaped() {
    for (code, clean) in [(0, true), (1, false)] {
        let fake = Fake::new(&format!("end-{code}"), &format!("exit {code}\n"));
        let (agent, rx) = fake.start(None);
        let pid = libc::pid_t::try_from(agent.id()).unwrap();
        assert_eq!(next(&rx), Said::Closed { clean });
        // SAFETY: signal 0 sends nothing; it only asks whether the process exists.
        assert_eq!(unsafe { libc::kill(pid, 0) }, -1);
    }
}

/// A localixd that reads nothing never holds the one who sends: what it cannot take waits in a
/// bounded queue, and past that a send is refused at once.
#[test]
fn a_child_that_reads_nothing_never_holds_the_sender() {
    let fake = Fake::new("deaf", "exec /bin/sleep 30\n");
    let (agent, _rx) = fake.start(None);
    let message = format!("{{\"pad\":\"{}\"}}", "x".repeat(64 << 10));
    let began = Instant::now();
    let refused = (0..WAITING * 2)
        .filter(|_| agent.send(&message).is_err())
        .count();
    assert!(refused > 0, "every send was taken");
    assert!(
        began.elapsed() < Duration::from_secs(2),
        "{:?}",
        began.elapsed()
    );
}
