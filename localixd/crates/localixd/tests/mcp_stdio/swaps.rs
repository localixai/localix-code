//! What is on the disk while `apply_patch` has two files swap names, and when it is cut: against a
//! running daemon, its calls watched on their way to it, the connection dropped, the call cancelled
//! and its client killed at each of them.

use std::cell::Cell;
use std::io::{Read as _, Write as _};
use std::net::Shutdown;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, SyncSender, sync_channel};

use localixd_conformance::Home;
use localixd_conformance::serve::Serve;
use serde_json::json;

use crate::harness::McpProc;
use crate::moves::{Found, SWAP, apply, folder, found, in_folder};

/// What befalls a patch at one piece of what it sends: whether that piece is sent on.
type Act = Box<dyn FnOnce() -> bool + Send>;

/// A socket before a daemon's own that sends on what comes to it. Once `armed`, it looks at a
/// folder before each piece it sends to the daemon, which has done all it was asked by then and
/// nothing more, and lets `act` befall the patch before the piece `at`.
struct Tap {
    armed: Arc<AtomicBool>,
    seen: Receiver<Found>,
}

impl Tap {
    fn before(daemon: &Path, socket: &Path, root: &Path, at: usize, act: Act) -> Self {
        let listener = UnixListener::bind(socket).unwrap();
        let armed = Arc::new(AtomicBool::new(false));
        let (saw, seen) = sync_channel(1024);
        let (daemon, root, watching) = (daemon.to_owned(), root.to_owned(), Arc::clone(&armed));
        aside(move || {
            // The one connection a patch goes by; those after it have nothing to do.
            let (client, _) = listener.accept().unwrap();
            let daemon = UnixStream::connect(&daemon).unwrap();
            let (from, to) = (daemon.try_clone().unwrap(), client.try_clone().unwrap());
            aside(move || pass(from, to, || true));
            let (mut act, mut pieces) = (Some(act), 0);
            pass(client, daemon, move || {
                if !watching.load(Ordering::SeqCst) {
                    return true;
                }
                let _test_ended = saw.send(found(&root));
                pieces += 1;
                match act.take_if(|_| pieces == at + 1) {
                    Some(act) => act(),
                    None => true,
                }
            });
        });
        Self { armed, seen }
    }
}

/// Runs `work` on a thread of its own, which ends with its connection or the test.
fn aside(work: impl FnOnce() + Send + 'static) {
    let _running = std::thread::Builder::new().spawn(work).unwrap();
}

/// Sends on what comes until `goes_on` says no.
fn pass(mut from: UnixStream, mut to: UnixStream, mut goes_on: impl FnMut() -> bool) {
    let mut piece = vec![0_u8; 64 * 1024];
    while let Ok(size @ 1..) = from.read(&mut piece) {
        if !goes_on() || to.write_all(&piece[..size]).is_err() {
            break;
        }
    }
    let _closed = (from.shutdown(Shutdown::Both), to.shutdown(Shutdown::Both));
}

/// The files of a swap, before it and after.
const APART: [(&str, &str, u32); 2] = [(".env", "secret\n", 0o600), ("example", "open\n", 0o644)];
const SWAPPED: [(&str, &str, &str); 2] =
    [(".env", "open\n", "644"), ("example", "secret\n", "600")];

/// A swap of two files, `act` befalling it at each piece of what it sends in turn until one is past
/// its end. Each time `after` is given the client, the answer it had if any, and then what is left.
/// At every moment both texts are there and the private one is private, and each file is in its
/// place, but between the two moves that put another there: both are beside it then.
fn swapped_at_each_piece(
    act: impl Fn(&McpProc) -> (Act, SyncSender<()>),
    after: impl Fn(&mut McpProc, u64, &SyncSender<()>) -> Option<String>,
    left: impl Fn(&Found, Option<&str>),
) {
    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    for at in 0.. {
        assert!(at < 200, "the patch is never done");
        let (_work, root) = folder(&APART);
        let front = Home::new();
        let sockets = [&home, &front].map(|home| home.path().join("daemon.sock"));
        let mut mcp = in_folder(front.path(), &root);
        let (act, go) = act(&mcp);
        let tap = Tap::before(&sockets[0], &sockets[1], &root, at, act);
        let (said, failed) = mcp.call_tool("workspace", &json!({ "action": "info" }));
        assert!(!failed, "{said}");
        tap.armed.store(true, Ordering::SeqCst);
        let patch = format!("*** Begin Patch\n{SWAP}*** End Patch\n");
        let call = json!({ "name": "apply_patch", "arguments": { "patch": patch } });
        let asked = mcp.start_request("tools/call", &call);
        let said = after(&mut mcp, asked, &go);

        let last = found(&root);
        let looks: Vec<Found> = tap.seen.try_iter().collect();
        for files in looks.iter().chain([&last]) {
            let case = format!("{files:?}, at {at}: {said:?}");
            for name in [".env", "example"] {
                let beside = ["before", "after"].map(|when| format!("{name}.{when}-patch"));
                let changing = beside.iter().all(|name| files.contains_key(name));
                assert!(
                    files.contains_key(name) || changing,
                    "{name} is gone: {case}"
                );
            }
            for text in ["secret\n", "open\n"] {
                let there = files.values().any(|(held, _)| held == text);
                assert!(there, "{text} is nowhere: {case}");
            }
            for (name, (text, mode)) in files {
                let private = text != "secret\n" || mode.ends_with("00");
                assert!(private, "{name} is {mode}: {case}");
            }
        }
        if looks.len() <= at {
            assert!(at > 9, "the patch sent {at} pieces: {said:?}");
            assert_swapped(&last);
            return;
        }
        left(&last, said.as_deref());
    }
}

fn assert_swapped(files: &Found) {
    let after =
        SWAPPED.map(|(name, text, mode)| (name.to_owned(), (text.to_owned(), mode.to_owned())));
    assert_eq!(files, &Found::from(after));
}

/// The text a patch is answered with.
fn answer(mcp: &mut McpProc, asked: u64) -> String {
    loop {
        let line = mcp.next_line();
        if line["id"] == json!(asked) {
            return line["result"]["content"][0]["text"]
                .as_str()
                .unwrap()
                .to_owned();
        }
    }
}

#[test]
fn a_swap_whose_connection_drops_says_where_each_file_is() {
    swapped_at_each_piece(
        |_| (Box::new(|| false), sync_channel(1).0),
        |mcp, asked, _| Some(answer(mcp, asked)),
        |files, said| {
            // Whatever is left beside the two is named.
            for name in files
                .keys()
                .filter(|name| ![".env", "example"].contains(&&***name))
            {
                assert!(said.unwrap().contains(name.as_str()), "{files:?}: {said:?}");
            }
        },
    );
}

#[test]
fn a_swap_whose_client_is_killed_leaves_both_files_and_the_next_patch_says_where() {
    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let met = Cell::new(0);
    swapped_at_each_piece(
        |mcp| {
            let pid = mcp.pid();
            let kill = move || {
                localixd_conformance::ending::kill_now(pid).unwrap();
                false
            };
            (Box::new(kill), sync_channel(1).0)
        },
        |mcp, _, _| {
            mcp.end();
            None
        },
        |files, _| {
            // The next patch about a file whose place is empty says where it is.
            let empty = [".env", "example"]
                .iter()
                .find(|name| !files.contains_key(**name));
            let Some(name) = empty else { return };
            met.set(met.get() + 1);
            let files: Vec<(&str, &str, u32)> = files
                .iter()
                .map(|(name, (text, _))| (&**name, &**text, 0o600))
                .collect();
            let (_work, root) = folder(&files);
            let next = format!("*** Update File: {name}\n@@\n-secret\n+other\n");
            let (said, failed) = apply(&mut in_folder(home.path(), &root), &next);
            let hint = format!(
                "`{name}` does not exist; `{name}.before-patch` beside it may be the file as it \
                 was before a patch that was stopped"
            );
            assert_eq!((said, failed), (hint, true));
        },
    );
    assert_eq!(met.get(), 2, "once for each file whose place is taken");
}

#[test]
fn a_cancelled_swap_is_made_whole_or_not_begun() {
    let begun = Cell::new(0);
    swapped_at_each_piece(
        |mcp| {
            let mut stdin = mcp.stdin();
            let (go, going) = sync_channel(1);
            let cancel = move || {
                // The patch is the second request; the ping is answered once the cancel is heard.
                let cancelled = json!({
                    "jsonrpc": "2.0", "method": "notifications/cancelled",
                    "params": { "requestId": 2 },
                });
                let ping = json!({ "jsonrpc": "2.0", "id": "heard", "method": "ping" });
                write!(stdin, "{cancelled}\n{ping}\n").unwrap();
                going.recv().unwrap();
                true
            };
            (Box::new(cancel), go)
        },
        |mcp, asked, go| {
            assert_eq!(asked, 2);
            if mcp.next_line()["id"] == "heard" {
                go.send(()).unwrap();
                // Its input ends at once, and it goes only when the patch has.
                mcp.end();
            }
            None
        },
        |files, _| {
            if files[".env"].0 == "open\n" {
                begun.set(begun.get() + 1);
                assert_swapped(files);
                return;
            }
            let (_work, root) = folder(&APART);
            assert_eq!(files, &found(&root));
        },
    );
    assert!(begun.get() > 5, "{} were made whole", begun.get());
}
