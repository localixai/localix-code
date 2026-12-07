//! localixd's socket as the daemon-terminal tests meet it: a WebSocket on a Unix socket
//! (RFC 6455), its frames read and written by hand. `Replay` stands in for `serve` before the
//! app's client and plays a recorded terminal's frames; `record` asks a real `serve` for a shell
//! and keeps every frame it sends, to be played, with what its viewer asked once the output was
//! in (a selection, a find) drawn in them.

use std::io::{BufRead as _, BufReader, Read, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde_json::{Value, json};
use sha1::{Digest as _, Sha1};

const GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

/// A text frame, masked (by a zero key, which leaves the payload as it is) when a client sends it.
fn send(to: &mut impl Write, text: &str, client: bool) -> std::io::Result<()> {
    let mut frame = vec![0x81];
    let mask = if client { 0x80 } else { 0 };
    match text.len() {
        len @ 0..126 => frame.push(mask | u8::try_from(len).map_err(std::io::Error::other)?),
        len @ 126..65536 => {
            frame.push(mask | 126);
            frame.extend(
                u16::try_from(len)
                    .map_err(std::io::Error::other)?
                    .to_be_bytes(),
            );
        }
        len => {
            frame.push(mask | 127);
            frame.extend((len as u64).to_be_bytes());
        }
    }
    if client {
        frame.extend([0; 4]);
    }
    frame.extend(text.as_bytes());
    to.write_all(&frame)
}

/// The next text message, its pieces joined and unmasked; none once the other end closes.
fn heard(from: &mut impl Read) -> Option<String> {
    let mut message = vec![];
    loop {
        let mut head = [0; 2];
        from.read_exact(&mut head).ok()?;
        let len = match head[1] & 0x7f {
            126 => {
                let mut n = [0; 2];
                from.read_exact(&mut n).ok()?;
                u64::from(u16::from_be_bytes(n))
            }
            127 => {
                let mut n = [0; 8];
                from.read_exact(&mut n).ok()?;
                u64::from_be_bytes(n)
            }
            n => u64::from(n),
        };
        let mut key = [0; 4];
        if head[1] & 0x80 != 0 {
            from.read_exact(&mut key).ok()?;
        }
        let mut payload = vec![0; usize::try_from(len).ok()?];
        from.read_exact(&mut payload).ok()?;
        payload
            .iter_mut()
            .zip(key.iter().cycle())
            .for_each(|(b, k)| *b ^= k);
        match head[0] & 0x0f {
            0x8 => return None,
            0x9 | 0xa => continue,
            _ => message.extend(payload),
        }
        if head[0] & 0x80 != 0 {
            return String::from_utf8(message).ok();
        }
    }
}

/// The upgrade's head, to its blank line, read from `from`.
fn head(from: &mut BufReader<UnixStream>) -> Vec<String> {
    let mut lines = vec![];
    loop {
        let mut line = String::new();
        if from.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
            return lines;
        }
        lines.push(line.trim_end().to_owned());
    }
}

/// A stand-in `serve` on a socket of its own, playing `frames` and then `exited` to the terminal
/// it opens, at its first attach.
pub(crate) struct Replay {
    pub(crate) socket: PathBuf,
    dir: PathBuf,
}

impl Replay {
    pub(crate) fn new(name: &str, frames: Vec<Value>, exited: Value) -> Self {
        let dir = std::env::temp_dir().join(format!("lc-replay-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let socket = dir.join("s");
        let _ = std::fs::remove_file(&socket);
        let listener = UnixListener::bind(&socket).unwrap();
        let playing = std::thread::Builder::new()
            .name("replay".into())
            .spawn(move || {
                let Ok((stream, _)) = listener.accept() else {
                    return;
                };
                play(stream, &frames, &exited);
            });
        playing.unwrap();
        Self { socket, dir }
    }
}

impl Drop for Replay {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn play(stream: UnixStream, frames: &[Value], exited: &Value) {
    let mut to = stream.try_clone().unwrap();
    let mut from = BufReader::new(stream);
    let key = (head(&mut from).iter())
        .find_map(|line| Some(line.strip_prefix("Sec-WebSocket-Key:")?.trim().to_owned()))
        .unwrap_or_default();
    let accept = STANDARD.encode(Sha1::new().chain_update(key).chain_update(GUID).finalize());
    let upgraded = format!(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\
         Sec-WebSocket-Accept: {accept}\r\n\r\n"
    );
    to.write_all(upgraded.as_bytes()).unwrap();
    let mut played = false;
    while let Some(text) = heard(&mut from) {
        let asked: Value = serde_json::from_str(&text).unwrap();
        let result = match asked["method"].as_str() {
            Some("initialize") => json!({ "protocolVersion": 2,
                "capabilities": { "_meta": { "ai.localix/protocol": 5 } } }),
            Some("_ai.localix/terminals/open") => json!({ "terminalId": "t" }),
            _ => json!({}),
        };
        let answer = json!({ "jsonrpc": "2.0", "id": asked["id"], "result": result });
        let _ = send(&mut to, &answer.to_string(), false);
        if asked["method"] == "_ai.localix/terminals/attach" && !played {
            played = true;
            let notify = |method: &str, mut params: Value| {
                params["terminalId"] = json!("t");
                json!({ "jsonrpc": "2.0", "method": method, "params": params }).to_string()
            };
            for frame in frames {
                let _ = send(
                    &mut to,
                    &notify("_ai.localix/terminals/frame", frame.clone()),
                    false,
                );
            }
            let _ = send(
                &mut to,
                &notify("_ai.localix/terminals/exited", exited.clone()),
                false,
            );
        }
    }
}

/// A real `serve` of `localixd` in `root/lxd/`, its `HOME` `root`, its `local` granted a shell
/// that runs `script`; stopped as it is dropped, however the test ends.
pub(crate) struct Daemon {
    localixd: PathBuf,
    root: PathBuf,
}

impl Daemon {
    pub(crate) fn start(localixd: &Path, root: &Path, script: &str) -> Self {
        let home = root.join("lxd");
        std::fs::create_dir_all(&home).unwrap();
        // The grant `localixd devices allow local terminals.shell` writes.
        let grant = "[devices.local]\nprofile = \"owner\"\nallow = [\"terminals.shell\"]\n";
        std::fs::write(home.join("access.toml"), grant).unwrap();
        let shell = root.join("shell");
        std::fs::write(&shell, format!("#!/bin/sh\n{script}\n")).unwrap();
        std::fs::set_permissions(&shell, std::os::unix::fs::PermissionsExt::from_mode(0o755))
            .unwrap();
        let daemon = Self {
            localixd: localixd.to_owned(),
            root: root.to_owned(),
        };
        // `acp` with nothing to say starts a `serve` in the background, waits (20 s at most)
        // until it listens, and ends.
        let started = daemon
            .run("acp")
            .env("SHELL", &shell)
            .spawn()
            .unwrap()
            .wait()
            .unwrap();
        assert!(started.success(), "localixd acp: {started}");
        daemon
    }

    pub(crate) fn socket(&self) -> PathBuf {
        self.root.join("lxd/daemon.sock")
    }

    fn run(&self, verb: &str) -> std::process::Command {
        let mut command = std::process::Command::new(&self.localixd);
        command
            .arg(verb)
            .env_clear()
            .env("LOCALIXD_HOME", self.root.join("lxd"));
        command
            .env("HOME", &self.root)
            .env("PATH", "/usr/bin:/bin")
            .env("TERM", "xterm-256color");
        command
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null());
        command.stderr(std::process::Stdio::null());
        command
    }
}

impl Drop for Daemon {
    fn drop(&mut self) {
        if let Ok(mut stop) = self.run("stop").spawn() {
            let _ = stop.wait();
        }
        let _ = std::fs::remove_dir_all(&self.root);
    }
}

/// How long a shell's frames must have stopped before its output counts as in and `asks` are
/// asked: its script waits longer than this before it ends.
pub(crate) const SETTLED: Duration = Duration::from_millis(800);
/// How long the serve may say nothing otherwise.
const QUIET_MOST: Duration = Duration::from_secs(30);

/// A shell of the `serve` on `socket`, opened in `cwd` at `(columns, rows)`: every frame it
/// sent, in order, until it exited, and how it exited. `asks` (a method and its params, the
/// terminal's id put in) are asked of it once no frame came for [`SETTLED`], each answered with
/// no error.
pub(crate) fn record(
    socket: &Path,
    cwd: &Path,
    (columns, rows): (u16, u16),
    asks: &[(&str, Value)],
) -> (Vec<Value>, Value) {
    let stream = UnixStream::connect(socket).unwrap();
    stream.set_read_timeout(Some(QUIET_MOST)).unwrap();
    let mut to = stream.try_clone().unwrap();
    let mut from = BufReader::new(stream);
    let upgrade = "GET /acp HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\n\
        Connection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\
        Sec-WebSocket-Version: 13\r\n\r\n";
    to.write_all(upgrade.as_bytes()).unwrap();
    let said = head(&mut from);
    assert!(
        said.first().is_some_and(|line| line.contains(" 101 ")),
        "{said:?}"
    );
    let ask = |to: &mut UnixStream, id: u64, method: &str, params: Value| {
        let message = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        send(to, &message.to_string(), true).unwrap();
    };
    let greeting = json!({ "protocolVersion": 2, "info": { "name": "localix-code-test", "version": "0" },
        "capabilities": { "_meta": { "ai.localix/protocol": 5 } } });
    ask(&mut to, 1, "initialize", greeting);
    let open = json!({ "source": { "kind": "shell" }, "cwd": cwd, "cols": columns, "rows": rows });
    ask(&mut to, 2, "_ai.localix/terminals/open", open);
    // The messages come over a channel, so a pause in them is waited for by its deadline.
    let (heard_one, messages) = std::sync::mpsc::sync_channel(64);
    std::thread::Builder::new()
        .name("record".into())
        .spawn(move || {
            while let Some(text) = heard(&mut from) {
                if heard_one.send(text).is_err() {
                    return;
                }
            }
        })
        .unwrap();
    let mut frames = vec![];
    // The terminal's id, once it is open, while its asks wait.
    let mut waiting = None;
    loop {
        let quiet = if waiting.is_some() {
            SETTLED
        } else {
            QUIET_MOST
        };
        let text = match messages.recv_timeout(quiet) {
            Ok(text) => text,
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) if waiting.is_some() => {
                let id: Value = waiting.take().unwrap_or_default();
                for (at, (method, params)) in (3..).zip(asks) {
                    let mut params = params.clone();
                    params["terminalId"] = id.clone();
                    ask(&mut to, at, method, params);
                }
                continue;
            }
            Err(why) => panic!("the serve ended or went quiet before the terminal did: {why}"),
        };
        let mut message: Value = serde_json::from_str(&text).unwrap();
        assert!(message.get("error").is_none(), "{message}");
        match message["method"].as_str() {
            Some("_ai.localix/terminals/frame") => frames.push(message["params"].take()),
            Some("_ai.localix/terminals/exited") => return (frames, message["params"].take()),
            None if message["id"] == 2 && !asks.is_empty() => {
                waiting = Some(message["result"]["terminalId"].clone());
            }
            _ => {}
        }
    }
}
