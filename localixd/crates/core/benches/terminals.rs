//! A terminal's screen through the core, with budgets (V7): what a program prints, from the
//! shell's read of it to the frame its viewer is sent (the engine's parse, the screen kept, the
//! rows that changed as spans and styles, the JSON). The core is on the shell's one task (P2):
//! while it draws a terminal, every other client's message waits.
//!
//! - A 64 KiB read of a build's output (coloured compiler lines) taken in and its frame sent: a
//!   program printing as fast as it can is read in pieces this size, so this is the cost per
//!   piece; 4 ms keeps a terminal printing flat out to a quarter of a phone's frame (16 ms) of
//!   the task, and is 16 MB a second, more than a person's terminal ever needs to show.
//! - The whole screen of a 200 x 60 terminal full of coloured text sent on an attach: a device
//!   opening a terminal waits on it once; 2 ms, an eighth of a frame.
//! - A frame of one changed row (a prompt's keystroke echoed) on that screen: the common case,
//!   each keystroke; 0.5 ms.
//! - A key typed (`input`) and its echo's frame, on a terminal no settled wait was asked of and
//!   on one an agent waits on (which keeps the screen as it was at each input): what a person
//!   feels between a key and its echo; 0.5 ms each.
//!
//! Measured on the machine that set them (an Apple silicon laptop, 2026-12-06, `cargo bench`):
//! the figures beside each budget below.

use std::collections::BTreeMap;
use std::hint::black_box;
use std::process::ExitCode;
use std::time::Duration;

use localixd_bench::Bench;
use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use localixd_contracts::frame::{Inbound, ReqId, ToClient};
use localixd_contracts::ids::TerminalId;
use localixd_contracts::time::Now;
use localixd_core::terminals::{Marks, Shell};
use localixd_core::{
    Bytes, ClientEvent, ConnId, Core, Effect, FolderRead, Input, Launch, ReadAnswer, ReadCall,
    TerminalCall, TerminalEvent,
};
use serde_json::{Value, json};

/// Measured: 0.22 ms (median).
const READ: Duration = Duration::from_millis(4);
/// Measured: 43 µs (median).
const ATTACH: Duration = Duration::from_millis(2);
/// Measured: 4.7 µs (median).
const KEYSTROKE: Duration = Duration::from_micros(500);
/// Measured: 135 µs with no wait ever asked, 180 µs with one asked before (median).
const TYPED: Duration = Duration::from_micros(500);

const FRAME: &str = "_ai.localix/terminals/frame";

/// The core, its clock, and the owner's connection that said `initialize`.
struct Rig {
    core: Core,
    now: u64,
    conn: ConnId,
    req: u64,
    /// The last error a request was answered with, said when the fixture fails.
    refused: Option<String>,
}

impl Rig {
    fn new() -> Self {
        let shell = Shell {
            login: Launch {
                argv: vec!["/bin/sh".to_owned(), "-l".to_owned()],
                env: BTreeMap::new(),
            },
            marks: Marks::default(),
            command: Launch {
                argv: vec!["/bin/sh".to_owned(), "-c".to_owned()],
                env: BTreeMap::new(),
            },
            locale: None,
        };
        let mut core = Core::new(localixd_testkit::boot(1)).with_shell(Some(shell));
        let conn = ConnId::new(1);
        // The owner, granted a shell (off by default, S1): the bench's terminal is one.
        let mut grant = DeviceGrant::owner();
        grant.decisions = (grant.decisions).with(Capability::TerminalsShell, Decision::Allow);
        let opened = Input::Client(conn, ClientEvent::Opened(Box::new(grant)));
        core.on(Now::default(), opened).for_each(drop);
        let mut rig = Self {
            core,
            now: 1,
            conn,
            req: 0,
            refused: None,
        };
        let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
        let info = json!({ "name": "b", "version": "0" });
        let init = json!({ "protocolVersion": 2, "capabilities": capabilities, "info": info });
        rig.request("initialize", init);
        rig
    }

    /// Takes `input` in, answers each folder read with the folder itself, and counts the
    /// frames sent; the terminal the core opened, if it did.
    fn on(&mut self, input: Input) -> (usize, Option<TerminalId>) {
        let now = Now::from_millis(self.now);
        let mut effects: Vec<Effect> = self.core.on(now, input).collect();
        let (mut frames, mut opened) = (0, None);
        while let Some(effect) = effects.pop() {
            // Every other effect (a log line, a resize, the bytes typed) asks nothing back.
            if let Effect::Read(ask, ReadCall::Folder(path)) = effect {
                let real = Input::Read(ask, ReadAnswer::Folder(FolderRead::Real(path)));
                effects.extend(self.core.on(now, real));
            } else if let Effect::Terminal(TerminalCall::Open(open)) = effect {
                opened = Some(open.id);
            } else if let Effect::Client(_, ToClient::Notify { method, .. }) = &effect {
                frames += usize::from(*method == FRAME);
            } else if let Effect::Client(_, ToClient::Answer { result: Err(e), .. }) = effect {
                self.refused = Some(format!("{e:?}"));
            }
        }
        (frames, opened)
    }

    fn request(&mut self, method: &str, params: Value) -> (usize, Option<TerminalId>) {
        self.req += 1;
        let frame = Inbound::Request {
            req: ReqId::new(self.req),
            method: method.to_owned(),
            params,
        };
        self.on(Input::from_client(self.conn, frame))
    }

    /// `bytes` printed by terminal `id`, then the frame timer: the frames sent.
    fn printed(&mut self, id: &TerminalId, bytes: &[u8]) -> usize {
        let output = TerminalEvent::Output(Bytes::new(bytes.to_vec()));
        let (mut frames, _) = self.on(Input::Terminal(id.clone(), output));
        if let Some(due) = self.core.next_due() {
            self.now = due.as_millis().max(self.now) + 1;
            frames += self.on(Input::Due).0;
        }
        frames
    }
}

/// Coloured compiler lines, `len` bytes of them.
fn build_output(len: usize) -> Vec<u8> {
    let mut out = Vec::with_capacity(len + 256);
    let mut n = 0_u32;
    while out.len() < len {
        let line = format!(
            "\x1b[1;32m   Compiling\x1b[0m crate-{n:05} v0.{}.{} (\x1b[36m/work/crates/crate-{n:05}\x1b[0m)\r\n",
            n % 40,
            n % 9
        );
        out.extend_from_slice(line.as_bytes());
        n = n.wrapping_add(1);
    }
    out.truncate(len);
    out
}

fn main() -> ExitCode {
    let mut bench = Bench::from_args();
    let mut rig = Rig::new();
    let open = json!({ "source": { "kind": "shell" }, "cwd": "/work", "cols": 200, "rows": 60 });
    let (first, opened) = rig.request("_ai.localix/terminals/open", open);
    let Some(id) = opened else {
        let why = rig.refused.unwrap_or_default();
        let said = format!("the bench's fixture failed: no terminal opened: {why}\n");
        let _said = std::io::Write::write_all(&mut std::io::stderr(), said.as_bytes());
        return ExitCode::FAILURE;
    };
    assert_eq!(first, 1, "the bench's fixture failed: no first frame");
    let read = build_output(64 * 1024);
    assert_eq!(
        rig.printed(&id, &read),
        1,
        "the bench's fixture failed: no frame of the read"
    );
    bench.measure(
        "a 64 KiB read of a build's output to its frame",
        READ,
        || {
            black_box(rig.printed(&id, &read));
        },
    );
    let attach = json!({ "terminalId": id });
    bench.measure("the whole 200x60 screen sent on attach", ATTACH, || {
        black_box(rig.request("_ai.localix/terminals/attach", attach.clone()));
    });
    let mut key = 0_u8;
    bench.measure(
        "one changed row's frame (a keystroke echoed)",
        KEYSTROKE,
        || {
            key = key.wrapping_add(1);
            black_box(rig.printed(&id, &[b'a' + key % 26]));
        },
    );
    typed(
        &mut bench,
        &mut rig,
        &id,
        "a key typed and echoed, no wait ever asked",
    );
    let settled = json!({ "terminalId": id, "for": { "kind": "settled" }, "timeoutMs": 1 });
    rig.request("_ai.localix/terminals/wait", settled);
    rig.now += 2;
    rig.on(Input::Due);
    typed(
        &mut bench,
        &mut rig,
        &id,
        "a key typed and echoed, a settled wait asked before",
    );
    bench.finish()
}

/// A key typed into terminal `id` and its echo printed, measured as `name`.
fn typed(bench: &mut Bench, rig: &mut Rig, id: &TerminalId, name: &'static str) {
    let input = json!({ "terminalId": id, "events": [{ "type": "text", "text": "k" }] });
    bench.measure(name, TYPED, || {
        black_box(rig.request("_ai.localix/terminals/input", input.clone()));
        black_box(rig.printed(id, b"k"));
    });
}
