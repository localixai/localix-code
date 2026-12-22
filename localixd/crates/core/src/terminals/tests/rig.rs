//! The run's rig: the terminals family with three connections and a shell, each effect it made
//! taken (a folder read answered with its real path, each frame applied to the screen its viewer
//! keeps), the due moments fired, and the model of who views what.

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::access::{Decision, Decisions, DeviceGrant};
use localixd_contracts::ext::terminal_frame::{TerminalCursor, TerminalFrame, TerminalStyle};
use localixd_contracts::frame::{ReqId, ToClient};
use localixd_contracts::ids::{DeviceId, TerminalId};
use serde_json::Value;

use super::super::{Call, Terminals};
use crate::access::touches::Touches as _;
use crate::effect::Effect;
use crate::harnesses::{Launch, Pool};
use crate::io::{FolderRead, ReadAnswer, ReadCall, TerminalCall};
use crate::machine::{self, Caller, Machine, Reply};
use crate::route::{Family, Parsed};
use crate::terminals::{Marks, Shell};
use crate::{ConnId, World};

/// Connections 1 and 2 are the person's own programs here (`local`); 3 is a device allowed nothing.
pub(super) const STRANGER: u64 = 3;

/// A terminal as the model has it.
#[derive(Debug, Default)]
pub(super) struct Kept {
    pub(super) id: Option<TerminalId>,
    pub(super) viewers: BTreeSet<u64>,
    pub(super) ended: bool,
    pub(super) closing: bool,
    pub(super) gone: bool,
    /// Whether its program reads a line hidden, as the system last said; none, it said nothing.
    pub(super) hidden: Option<bool>,
}

/// One span as a viewer draws it: its column, its text, its look, whether it is wide.
pub(super) type Drawn = (u64, String, Option<TerminalStyle>, bool);

/// The screen a viewer keeps from the frames it was sent.
#[derive(Debug, Default, Clone, PartialEq)]
pub(super) struct Seen {
    pub(super) rows: BTreeMap<u64, Vec<Drawn>>,
    pub(super) cursor: Option<TerminalCursor>,
    pub(super) size: (u64, u64),
    /// The last notification it heard: `exited` once the program ended.
    pub(super) last: Option<String>,
    /// The first row it is shown, as `scroll.offset` counts it.
    pub(super) offset: u64,
    /// The columns selected in each row that has any.
    pub(super) selected: BTreeMap<u64, (u64, u64)>,
    /// Its find's matches in view: row, first column, last.
    pub(super) matches: Vec<(u64, u64, u64)>,
    /// Where its find is, as its last frame said: the current match from 1, and how many.
    pub(super) found: Option<(u64, u64)>,
}

impl Seen {
    /// `frame` applied: a full one starts over, every line it holds replaces that row.
    pub(super) fn apply(&mut self, frame: &TerminalFrame) {
        if frame.full {
            self.rows.clear();
        }
        for line in &frame.lines {
            let drawn = (line.spans.iter())
                .map(|span| {
                    let style = span.style.map(|at| {
                        let at = usize::try_from(at.get()).unwrap();
                        frame.styles[at].clone()
                    });
                    (span.x.get(), span.text.clone(), style, span.wide.is_some())
                })
                .collect();
            self.rows.insert(line.y.get(), drawn);
            match line.selected {
                Some(columns) => {
                    let columns = (columns.from.get(), columns.to.get());
                    self.selected.insert(line.y.get(), columns);
                }
                None => {
                    self.selected.remove(&line.y.get());
                }
            }
        }
        if frame.full {
            self.selected
                .retain(|y, _| frame.lines.iter().any(|line| line.y.get() == *y));
        }
        self.offset = frame.scroll.offset.get();
        self.matches = (frame.matches.iter().flatten())
            .map(|mark| (mark.y.get(), mark.from.get(), mark.to.get()))
            .collect();
        self.found = (frame.found.as_ref()).map(|found| (found.at.get(), found.total.get()));
        self.cursor = frame.cursor.clone();
        self.size = (frame.cols.get(), frame.rows.get());
        // A screen made smaller has no rows past its height.
        self.rows.retain(|y, _| *y < frame.rows.get());
    }
}

pub(super) struct Rig {
    pub(super) terminals: Terminals,
    pub(super) world: World,
    pub(super) model: Vec<Kept>,
    /// What each connection has seen of each terminal.
    pub(super) seen: BTreeMap<(u64, TerminalId), Seen>,
    pub(super) req: u64,
    /// The bytes each program was sent (typing, and its queries answered), in order.
    pub(super) sent: Vec<u8>,
    /// The frames heard, in order.
    pub(super) frames: Vec<TerminalFrame>,
    /// What else each connection heard of a terminal's program, in order: its method and params.
    pub(super) events: Vec<(u64, String, Value)>,
    /// How each connection was told a terminal's program ended, in order, without its id.
    pub(super) exits: Vec<(u64, Value)>,
    /// What the PTYs were asked to open as and resized to, in order.
    pub(super) pty: Vec<TerminalCall>,
}

impl Rig {
    pub(super) fn new() -> Self {
        let mut world = World::new("0".to_owned(), Pool::new(Vec::new(), None), 7, 0);
        let stranger = DeviceGrant {
            device: DeviceId::try_from("stranger".to_owned()).unwrap(),
            name: "stranger".to_owned(),
            decisions: Decisions::all(Decision::Deny),
            folders: None,
            harnesses: None,
            no_role: None,
            paths: localixd_contracts::access::PathFlavor::Posix,
        };
        for (conn, grant) in [
            (1, DeviceGrant::local()),
            (2, DeviceGrant::local()),
            (3, stranger),
        ] {
            world.peers.open(ConnId::new(conn), grant);
            world
                .peers
                .initialized(ConnId::new(conn), crate::Speaks::Extension);
        }
        let shell = Shell {
            login: Launch {
                argv: vec!["/bin/sh".to_owned()],
                env: BTreeMap::new(),
            },
            marks: Marks {
                set: vec![("ZDOTDIR".to_owned(), "/marks".to_owned())],
                kept: vec![("ZDOTDIR".to_owned(), "OWN_ZDOTDIR".to_owned())],
            },
            command: Launch {
                argv: vec!["/bin/sh".to_owned(), "-c".to_owned()],
                env: BTreeMap::new(),
            },
            locale: None,
        };
        Self {
            terminals: Terminals::new(Some(shell)),
            world,
            model: Vec::new(),
            seen: BTreeMap::new(),
            req: 0,
            sent: Vec::new(),
            frames: Vec::new(),
            events: Vec::new(),
            exits: Vec::new(),
            pty: Vec::new(),
        }
    }

    /// Makes `method` from `conn`; answers its folder read; checks what was sent; gives its answer.
    pub(super) fn call(&mut self, conn: u64, method: &str, params: Value) -> Result<Value, i32> {
        let answers = self.send(conn, method, params);
        assert_eq!(answers.len(), 1, "{method} answered once");
        answers.into_iter().next().unwrap()
    }

    /// Makes `method` from `conn` and gives what was answered by now: none for a call that
    /// answers later (a wait).
    pub(super) fn send(
        &mut self,
        conn: u64,
        method: &str,
        params: Value,
    ) -> Vec<Result<Value, i32>> {
        self.begin(conn, method, params);
        self.settle()
    }

    /// Makes `method` from `conn`, what it reads still unanswered.
    pub(super) fn begin(&mut self, conn: u64, method: &str, params: Value) {
        self.req += 1;
        let Parsed::Mine(Ok(mut call)) = Call::parse(method, params) else {
            panic!("{method} does not parse");
        };
        // The gate hands on a folder named by the real path it was decided on.
        if matches!(&call, Call::Open(open) if open.cwd.is_some()) {
            call.decided("/real/w".to_owned()).unwrap();
        }
        let from = Caller {
            conn: ConnId::new(conn),
            req: ReqId::new(self.req),
        };
        self.terminals.call(&mut self.world, from, call);
    }

    /// Fires every due moment, in order, at its moment, until none is armed.
    pub(super) fn flush(&mut self) {
        assert_eq!(self.flush_answers(), Vec::new());
    }

    /// Fires every due moment as `flush` does, and gives what was answered by them.
    pub(super) fn flush_answers(&mut self) -> Vec<Result<Value, i32>> {
        let mut answers = Vec::new();
        while let Some(at) = self.world.deadlines.next() {
            self.world.now = self.world.now.max(at);
            let Some(due) = self.world.deadlines.take_due(self.world.now) else {
                break;
            };
            let machine::Due::Terminals(due) = due else {
                panic!("only the terminals arm here")
            };
            self.terminals.due(&mut self.world, due);
            answers.extend(self.settle());
        }
        answers
    }

    /// Takes every effect: a folder read is answered with its real path, each notification is
    /// held to the model, the answers are given back.
    #[expect(
        clippy::wildcard_enum_match_arm,
        reason = "the run reads only the effects the model checks"
    )]
    pub(super) fn settle(&mut self) -> Vec<Result<Value, i32>> {
        let mut answers = Vec::new();
        while !self.world.out.is_empty() {
            for effect in std::mem::take(&mut self.world.out) {
                match effect {
                    Effect::Read(ask, call) => {
                        let waiting = self.world.asks.remove(&ask).unwrap().waiting;
                        let machine::Waiting::Terminals(waiting) = waiting else {
                            panic!()
                        };
                        // A process's parent is its id less its last digit: 4321, 432, 43, 4.
                        let read = match call {
                            ReadCall::Lineage(pid) => ReadAnswer::Lineage(
                                std::iter::successors(Some(pid), |pid| Some(pid / 10))
                                    .take_while(|pid| *pid > 0)
                                    .collect(),
                            ),
                            _ => ReadAnswer::Folder(FolderRead::Real("/real/w".to_owned())),
                        };
                        self.terminals
                            .answered(&mut self.world, waiting, Reply::Read(read));
                    }
                    Effect::Client(_, ToClient::Answer { result, .. }) => {
                        let result = result.map(|json| json.value());
                        answers.push(result.map_err(|error| i32::from(error.code)));
                    }
                    Effect::Client(conn, ToClient::Notify { method, params }) => {
                        self.heard(conn, method, &params.value());
                    }
                    Effect::Terminal(TerminalCall::Open(open)) => {
                        assert_eq!(open.cwd, "/real/w");
                        self.pty.push(TerminalCall::Open(open));
                    }
                    Effect::Terminal(resize @ TerminalCall::Resize(..)) => self.pty.push(resize),
                    Effect::Terminal(TerminalCall::Input(_, bytes)) => {
                        self.sent.extend_from_slice(bytes.as_slice());
                    }
                    _ => {}
                }
            }
        }
        answers
    }

    /// A notification a connection heard, held to the model.
    pub(super) fn heard(&mut self, conn: ConnId, method: &str, params: &Value) {
        let conn = (1..=3).find(|n| ConnId::new(*n) == conn).unwrap();
        assert_ne!(
            conn, STRANGER,
            "a device that may not reach a terminal hears nothing of it"
        );
        let id: TerminalId = serde_json::from_value(params["terminalId"].clone()).unwrap();
        // A terminal the model does not hold yet is the one this call opens: its opener is
        // sent its screen before the model learns its id from the answer.
        if let Some(kept) = self.model.iter().find(|k| k.id.as_ref() == Some(&id)) {
            assert!(kept.viewers.contains(&conn), "only a viewer hears");
        }
        let seen = self.seen.entry((conn, id)).or_default();
        match method {
            "_ai.localix/terminals/frame" => {
                let frame: TerminalFrame = serde_json::from_value(params.clone()).unwrap();
                seen.apply(&frame);
                self.frames.push(frame);
            }
            "_ai.localix/terminals/exited" => {
                let mut end = params.clone();
                end.as_object_mut().unwrap().remove("terminalId");
                self.exits.push((conn, end));
            }
            "_ai.localix/terminals/title"
            | "_ai.localix/terminals/folder"
            | "_ai.localix/terminals/bell"
            | "_ai.localix/terminals/clipboard"
            | "_ai.localix/terminals/notice"
            | "_ai.localix/terminals/status"
            | "_ai.localix/terminals/step"
            | "_ai.localix/terminals/foreground"
            | "_ai.localix/terminals/secret" => {
                self.events.push((conn, method.to_owned(), params.clone()));
                return;
            }
            other => panic!("{other} is not the terminals'"),
        }
        seen.last = Some(method.to_owned());
    }

    pub(super) fn live(&self, at: usize) -> Option<usize> {
        let live: Vec<usize> = (0..self.model.len())
            .filter(|i| !self.model[*i].gone)
            .collect();
        (!live.is_empty()).then(|| live[at % live.len()])
    }
}
