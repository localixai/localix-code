//! The steps of a run of the terminals family's model (`tests.rs`) and what is checked after
//! each: what an operation does to the family and to the model, and that every viewer's screen
//! is the one drawn whole anew.

use super::super::TERMINALS;
use super::super::screen::{Ids, Screen, Told};
use super::rig::{Kept, Rig, STRANGER, Seen};
use crate::ConnId;
use crate::input::Ended;
use crate::io::{Bytes, TerminalEvent};
use crate::machine::Machine;
use localixd_contracts::access::ACCESS_REFUSED;
use localixd_contracts::ext::terminals::TerminalsListResult;
use localixd_contracts::ids::TerminalId;
use localixd_vt::{Engine, Frame, View};
use proptest::prelude::*;
use serde_json::{Value, json};
use std::collections::BTreeSet;

/// One step of a run.
#[derive(Debug, Clone)]
pub(super) enum Op {
    Open(u64),
    Output(usize, Vec<u8>),
    Exit(usize),
    Attach(u64, usize),
    Detach(u64, usize),
    Type(u64, usize),
    Resize(u64, usize, u16, u16),
    Scroll(u64, usize, i64),
    Close(u64, usize),
    Leave(u64),
    Clear(u64, usize),
    Wait(u64, usize, bool, Vec<u8>),
    Typing(usize, Option<bool>),
}

/// What a program writes: text, lines, colours, wide characters, moves, clears, the other
/// screen, held frames, and now and then any bytes at all.
fn written() -> impl Strategy<Value = Vec<u8>> {
    let piece = prop_oneof![
        "[a-z ]{1,12}".prop_map(String::into_bytes),
        Just(b"\r\n".to_vec()),
        Just("\u{6f22}\u{5b57}".as_bytes().to_vec()),
        Just(b"\x1b[31;1m".to_vec()),
        Just(b"\x1b[38;2;10;200;30m".to_vec()),
        Just(b"\x1b[0m".to_vec()),
        Just(b"\x1b[2J\x1b[H".to_vec()),
        Just(b"\x1b[3;5H".to_vec()),
        Just(b"\x1b[K".to_vec()),
        Just(b"\x1b[?1049h".to_vec()),
        Just(b"\x1b[?1049l".to_vec()),
        Just(b"\x1b[?2026h".to_vec()),
        Just(b"\x1b[?2026l".to_vec()),
        Just(b"\x1b[?25l".to_vec()),
        Just(b"\x1b[?25h".to_vec()),
        proptest::collection::vec(any::<u8>(), 1..12),
    ];
    proptest::collection::vec(piece, 1..8).prop_map(|pieces| pieces.concat())
}

pub(super) fn op() -> impl Strategy<Value = Op> {
    let conn = 1_u64..=3;
    let at = 0_usize..20;
    prop_oneof![
        1 => (1_u64..=2).prop_map(Op::Open),
        4 => (at.clone(), written()).prop_map(|(at, bytes)| Op::Output(at, bytes)),
        1 => at.clone().prop_map(Op::Exit),
        1 => (conn.clone(), at.clone()).prop_map(|(conn, at)| Op::Attach(conn, at)),
        1 => (conn.clone(), at.clone()).prop_map(|(conn, at)| Op::Detach(conn, at)),
        1 => (1_u64..=2, at.clone()).prop_map(|(conn, at)| Op::Type(conn, at)),
        1 => (1_u64..=2, at.clone(), 2_u16..120, 2_u16..50)
            .prop_map(|(conn, at, cols, rows)| Op::Resize(conn, at, cols, rows)),
        1 => (1_u64..=2, at.clone(), -30_i64..30).prop_map(|(conn, at, by)| Op::Scroll(conn, at, by)),
        1 => (1_u64..=2, at.clone()).prop_map(|(conn, at)| Op::Close(conn, at)),
        1 => conn.prop_map(Op::Leave),
        1 => (1_u64..=2, at.clone()).prop_map(|(conn, at)| Op::Clear(conn, at)),
        1 => (1_u64..=2, at.clone(), any::<bool>(), prop_oneof![Just(b"zz\r\n".to_vec()), written()])
            .prop_map(|(conn, at, text, bytes)| Op::Wait(conn, at, text, bytes)),
        1 => (at, proptest::option::of(any::<bool>())).prop_map(|(at, hidden)| Op::Typing(at, hidden)),
    ]
}

impl Rig {
    pub(super) fn step(&mut self, op: Op) {
        match op {
            Op::Open(conn) => self.open(conn),
            Op::Output(at, bytes) => {
                let Some(at) = self.live(at) else { return };
                let id = self.model[at].id.clone().unwrap();
                let heard = TerminalEvent::Output(Bytes::new(bytes));
                self.terminals.heard(&mut self.world, &id, heard);
                assert_eq!(self.settle(), Vec::new());
            }
            Op::Exit(at) => self.exit(at),
            Op::Attach(conn, at) => self.attach(conn, at),
            Op::Detach(conn, at) => {
                let Some(at) = self.live(at) else { return };
                self.model[at].viewers.remove(&conn);
                let id = self.model[at].id.clone().unwrap();
                self.seen.remove(&(conn, id.clone()));
                let said = self.call(
                    conn,
                    "_ai.localix/terminals/detach",
                    json!({"terminalId": id}),
                );
                assert!(said.is_ok());
            }
            Op::Type(conn, at) => {
                let params = |id| {
                    json!({"terminalId": id, "events": [
                        {"type": "text", "text": "ls"},
                        {"type": "key", "code": "Enter"},
                        {"type": "key", "code": "KeyC", "text": "c", "mods": {"ctrl": true}},
                        {"type": "paste", "text": "a\nb"},
                    ]})
                };
                self.on_live(conn, at, "input", params, |kept| !kept.ended);
            }
            Op::Resize(conn, at, cols, rows) => {
                let params = |id| json!({"terminalId": id, "cols": cols, "rows": rows});
                self.on_live(conn, at, "resize", params, |_| true);
            }
            // A view is a viewer's own: a connection that does not view it has none to move.
            Op::Scroll(conn, at, by) => {
                let params = |id| json!({"terminalId": id, "by": by});
                self.on_live(conn, at, "scroll", params, |kept| {
                    kept.viewers.contains(&conn)
                });
            }
            Op::Close(conn, at) => {
                let Some(at) = self.live(at) else { return };
                let id = self.model[at].id.clone().unwrap();
                let said = self.call(
                    conn,
                    "_ai.localix/terminals/close",
                    json!({"terminalId": id}),
                );
                let kept = &mut self.model[at];
                if kept.closing {
                    assert_eq!(said, Err(-32602), "a terminal being closed is not there");
                } else {
                    assert!(said.is_ok());
                    (kept.closing, kept.gone) = (!kept.ended, kept.ended);
                }
            }
            Op::Leave(conn) => {
                self.terminals.closed(&mut self.world, ConnId::new(conn));
                for kept in &mut self.model {
                    kept.viewers.remove(&conn);
                }
                self.seen.retain(|(at, _), _| *at != conn);
            }
            Op::Clear(conn, at) => {
                let params = |id| json!({"terminalId": id});
                self.on_live(conn, at, "clear", params, |_| true);
            }
            Op::Wait(conn, at, text, bytes) => self.settled_wait(conn, at, text, bytes),
            Op::Typing(at, hidden) => self.typing(at, hidden),
        }
    }

    /// A call on a live terminal from `conn`: taken when `takes` says the model takes it, else
    /// `-32602`; a closing one is gone.
    fn on_live(
        &mut self,
        conn: u64,
        at: usize,
        what: &str,
        params: impl Fn(TerminalId) -> Value,
        takes: impl Fn(&Kept) -> bool,
    ) {
        let Some(at) = self.live(at) else { return };
        let id = self.model[at].id.clone().unwrap();
        let said = self.call(conn, &format!("_ai.localix/terminals/{what}"), params(id));
        let kept = &self.model[at];
        if kept.closing || !takes(kept) {
            assert_eq!(said, Err(-32602), "{what} of one closing or ended");
        } else {
            assert_eq!(said, Ok(json!({})), "{what}");
        }
    }

    fn exit(&mut self, at: usize) {
        let Some(at) = self.live(at).filter(|at| !self.model[*at].ended) else {
            return;
        };
        let kept = &mut self.model[at];
        (kept.ended, kept.gone, kept.hidden) = (true, kept.closing, None);
        let id = kept.id.clone().unwrap();
        let ended = Ended {
            code: Some(0),
            signal: None,
            stopped: false,
        };
        self.terminals
            .heard(&mut self.world, &id, TerminalEvent::Exited(ended));
        assert_eq!(self.settle(), Vec::new());
        self.flush();
        for conn in &self.model[at].viewers {
            let last = self
                .seen
                .get(&(*conn, id.clone()))
                .and_then(|s| s.last.clone());
            assert_eq!(
                last.as_deref(),
                Some("_ai.localix/terminals/exited"),
                "the program's end is the last a viewer hears"
            );
        }
    }

    fn open(&mut self, conn: u64) {
        let params = json!({"source": {"kind": "shell"}, "cwd": "/w", "cols": 80, "rows": 24});
        let said = self.call(conn, "_ai.localix/terminals/open", params);
        let running = self.model.iter().filter(|k| !k.gone && !k.ended).count();
        if running >= TERMINALS {
            return assert_eq!(said, Err(-32015), "at most {TERMINALS} run");
        }
        // An ended one holds no place: the oldest is let go of for the new one.
        if self.model.iter().filter(|k| !k.gone).count() >= TERMINALS {
            let oldest = self.model.iter_mut().find(|k| !k.gone && k.ended);
            oldest.unwrap().gone = true;
        }
        let id: TerminalId = serde_json::from_value(said.unwrap()["terminalId"].clone()).unwrap();
        assert!(
            self.seen.contains_key(&(conn, id.clone())),
            "the opener is sent the screen at once"
        );
        self.model.push(Kept {
            id: Some(id),
            viewers: BTreeSet::from([conn]),
            ..Kept::default()
        });
    }

    fn attach(&mut self, conn: u64, at: usize) {
        let Some(at) = self.live(at) else { return };
        let id = self.model[at].id.clone().unwrap();
        let params = json!({"terminalId": id});
        let closing = self.model[at].closing;
        if conn == STRANGER || closing {
            let said = self.call(conn, "_ai.localix/terminals/attach", params);
            let code = if closing { -32602 } else { ACCESS_REFUSED };
            return assert_eq!(
                said,
                Err(code),
                "a stranger is refused, a closing one is gone"
            );
        }
        self.model[at].viewers.insert(conn);
        let said = self.call(conn, "_ai.localix/terminals/attach", params);
        assert_eq!(said, Ok(json!({})));
        let seen = &self.seen[&(conn, id)];
        let ended = self.model[at].ended;
        let last = seen.last.as_deref();
        assert_eq!(
            last,
            Some(if ended {
                "_ai.localix/terminals/exited"
            } else {
                "_ai.localix/terminals/frame"
            }),
            "attaching sends the screen, then the end when there is one"
        );
    }

    /// Every viewer's screen, the frames sent to it applied in turn, is the screen drawn whole
    /// with its own look.
    pub(super) fn screens_agree(&mut self) {
        self.flush();
        for terminal in &mut self.terminals.open {
            let conns: Vec<ConnId> = terminal.viewers.keys().copied().collect();
            for conn in conns {
                let look = terminal
                    .viewers
                    .get_mut(&conn)
                    .unwrap()
                    .look(&terminal.screen);
                terminal.show(look);
                let mut view = Engine::view(&terminal.screen).unwrap();
                let mut frame = Frame::default();
                assert!(view.frame(&terminal.screen, &mut frame, true));
                let mut drawn = Screen::default();
                drawn.update(&frame, &mut Ids::default());
                let whole = drawn.message(&terminal.id, None, &mut Told::default(), None);
                let mut fresh = Seen::default();
                fresh.apply(&whole.unwrap());
                let conn = (1..=2).find(|n| ConnId::new(*n) == conn).unwrap();
                let seen = &self.seen[&(conn, terminal.id.clone())];
                assert_eq!(seen.rows, fresh.rows, "rows of {conn}");
                assert_eq!(seen.cursor, fresh.cursor, "cursor of {conn}");
                assert_eq!(seen.size, fresh.size, "size of {conn}");
            }
        }
    }

    /// `list` from the owner's connection is what the model holds, and the stranger's is empty.
    pub(super) fn listed(&mut self) {
        let said = self
            .call(1, "_ai.localix/terminals/list", Value::Null)
            .unwrap();
        let listed: TerminalsListResult = serde_json::from_value(said).unwrap();
        let expected: Vec<_> = (self.model.iter())
            .filter(|k| !k.gone && !k.closing)
            .map(|k| (k.id.clone().unwrap(), k.ended, k.hidden == Some(true)))
            .collect();
        let got: Vec<_> = (listed.terminals.iter())
            .map(|t| {
                (
                    t.terminal_id.clone(),
                    t.exited.is_some(),
                    t.secret.is_some(),
                )
            })
            .collect();
        assert_eq!(got, expected);
        let said = self
            .call(STRANGER, "_ai.localix/terminals/list", Value::Null)
            .unwrap();
        assert_eq!(said["terminals"], json!([]));
    }
}
