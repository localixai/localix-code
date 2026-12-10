//! Test support, compiled only into test builds (the `test-server` feature, which nothing but
//! this crate's own dev-dependency turns on): a server directory of a test's own, and the binary
//! run against it. The lock and the socket live in `LOCALIX_CODE_TEST_DIR`, and a server of a test
//! build never opens a window, so no test touches the person's server or shows a thing. Its
//! terminals are a stand-in localixd's, served in the same directory (`LOCALIXD_HOME`), never the
//! person's daemon.
#![expect(
    clippy::unwrap_used,
    clippy::panic,
    clippy::disallowed_methods,
    reason = "test support: a panic fails the test; it waits for a server to exit, which has no event to wait on"
)]

use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, sync_channel};
use std::time::Duration;

use serde_json::Value;

use crate::client::{Client, Notes};
use crate::terminal::daemon::stand_in::terminals::Terminals;

/// The folder of a home's stand-in localixd (its `LOCALIXD_HOME`).
const DAEMON: &str = "localixd";
/// How many terminals a home's stand-in holds at once: localixd's own default.
const TERMINALS_MOST: usize = 16;

/// A directory for one test's server, which is stopped (by the pid in its lock) and removed when
/// the test ends, and the stand-in localixd its terminals open on.
pub struct Home {
    exe: &'static str,
    dir: PathBuf,
    _terminals: Terminals,
}

impl Home {
    /// `exe` is the binary under test (`env!("CARGO_BIN_EXE_localix-code")`).
    pub fn new(exe: &'static str, name: &str) -> Self {
        // Short: a unix socket's path is limited to about a hundred bytes.
        let dir = PathBuf::from(format!("/tmp/ldk-{}-{name}", std::process::id()));
        std::fs::create_dir_all(dir.join(DAEMON)).unwrap();
        let terminals = Terminals::serve(dir.join(DAEMON).join("daemon.sock"), TERMINALS_MOST);
        Self {
            exe,
            _terminals: terminals.unwrap(),
            dir,
        }
    }

    /// The binary under test.
    pub fn exe(&self) -> &'static str {
        self.exe
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn socket(&self) -> PathBuf {
        self.dir.join("desk.sock")
    }

    /// The app with this home's environment, as the person opens it (it takes no argument): its
    /// directory for the lock and the socket, and the same for the files, so nothing reaches
    /// the person's.
    pub fn command(&self, cwd: &Path) -> Command {
        self.command_of(Path::new(self.exe), cwd)
    }

    /// `command` for the binary at `exe` (a copy a test replaces).
    pub fn command_of(&self, exe: &Path, cwd: &Path) -> Command {
        let mut command = Command::new(exe);
        command
            .current_dir(cwd)
            .env("LOCALIX_CODE_TEST_DIR", &self.dir)
            .env("LOCALIX_CODE_HOME", &self.dir)
            .env("LOCALIXD_HOME", self.dir.join(DAEMON))
            .env("XDG_CONFIG_HOME", &self.dir);
        command
    }

    pub fn run(&self, cwd: &Path) -> Output {
        Self::finish(&mut self.command(cwd))
    }

    /// `command` run to its end. The test's own timeout is the harness's: a call that hangs is
    /// a failed test.
    pub fn finish(command: &mut Command) -> Output {
        command.output().unwrap()
    }

    /// One `window` call from a caller in `cwd`, over the API (`window/call`), the server
    /// started first if none listens: whether it came to what it asked, and what it said.
    pub fn window(&self, cwd: &Path, json: &str) -> (bool, String) {
        let args: Value = serde_json::from_str(json).unwrap();
        if UnixStream::connect(self.socket()).is_err() {
            self.start(&[]);
        }
        let caller = crate::client::Caller::at(cwd, None);
        let starts = args.get("action").and_then(Value::as_str) == Some("open")
            || args.get("command").is_some();
        let params = caller.with(serde_json::json!({
            "cwd": cwd.display().to_string(),
            "env": starts.then(crate::client::environment),
            "args": args,
            "idempotencyKey": crate::token(),
        }));
        let (client, _) = self.client();
        match client.request("window/call", params) {
            Ok(answer) => (true, said(&answer)),
            Err(crate::client::Error::Rpc(why)) => (false, why.message),
            Err(why) => panic!("window/call: {why:?}"),
        }
    }

    /// The app opened now, as the person opens it, with `envs` added to its environment (a
    /// build of another name); it is not this test's child (it ends with `quit`, or when the
    /// test does). Returns once it listens.
    pub fn start(&self, envs: &[(&str, &str)]) {
        let mut command = Command::new("sh");
        command
            .arg("-c")
            .arg("\"$0\" </dev/null >/dev/null 2>&1 &")
            .arg(self.exe)
            .env("LOCALIX_CODE_TEST_DIR", &self.dir)
            .env("LOCALIX_CODE_HOME", &self.dir)
            .env("LOCALIXD_HOME", self.dir.join(DAEMON))
            .env("XDG_CONFIG_HOME", &self.dir);
        for (name, value) in envs {
            command.env(name, value);
        }
        command.status().unwrap();
        Self::until("the server listens", || {
            UnixStream::connect(self.socket()).is_ok()
        });
    }

    /// Until `want` holds, within ten seconds.
    pub fn until(what: &str, want: impl Fn() -> bool) {
        for _ in 0..200 {
            if want() {
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        panic!("never: {what}");
    }

    /// A client of this home's server, handshake done, and the notifications it hears.
    pub fn client(&self) -> (Client, Receiver<(String, Value)>) {
        let (sender, received) = sync_channel(64);
        let notes: Notes = Arc::new(move |method, params| {
            let _ = sender.try_send((method.to_string(), params.clone()));
        });
        let stream = UnixStream::connect(self.socket()).unwrap();
        (Client::over(stream, &notes).unwrap(), received)
    }

    /// The pid the server's lock names, if there is one.
    pub fn pid(&self) -> Option<i32> {
        std::fs::read_to_string(self.dir.join("desk.lock"))
            .ok()?
            .trim()
            .parse()
            .ok()
    }

    /// Whether process `pid` exists.
    pub fn alive(pid: i32) -> bool {
        // SAFETY: signal 0 only asks whether the process exists.
        unsafe { libc::kill(pid, 0) == 0 }
    }

    /// Until `pid` is gone, for five seconds.
    pub fn wait_gone(pid: i32) {
        for _ in 0..50 {
            if !Self::alive(pid) {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        let pid = self.pid();
        if let Ok(stream) = UnixStream::connect(self.socket()) {
            let notes: Notes = Arc::new(|_, _| {});
            if let Ok(client) = Client::over(stream, &notes) {
                let _ = client.request("app/quit", serde_json::json!({}));
            }
        }
        if let Some(pid) = pid {
            Self::wait_gone(pid);
            // SAFETY: as above; a server that did not stop is ended.
            unsafe { libc::kill(pid, libc::SIGKILL) };
        }
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

/// `method` asked of `client`, and what it answered; a failure fails the test.
pub fn asked(client: &Client, method: &str, params: Value) -> Value {
    client.request(method, params).unwrap().value
}

/// What an answer says: its text, and for a picture that came as bytes, its size.
fn said(answer: &crate::client::Answer) -> String {
    let text = answer.value["text"]
        .as_str()
        .unwrap_or_default()
        .to_string();
    match &answer.blob {
        Some(blob) => format!("{text}\n\nScreenshot ({} bytes)", blob.bytes.len()),
        None => text,
    }
}
