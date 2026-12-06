//! The terminals family against a simple model of it (V1, seeded): every byte a terminal wrote,
//! in a vector, and the connections attached. Each attached connection whose device may reach the
//! terminal hears its output once, in order, with no gap from the cursor it attached at; one whose
//! device may not hears nothing and is refused (S1); a connection leaving only detaches (D6); at
//! most [`TERMINALS`] are open; `list` says what the model holds; every call is answered once.

mod rig;

use std::collections::BTreeSet;

use localixd_contracts::access::{ACCESS_REFUSED, Capability, Decision, DeviceGrant};
use localixd_contracts::ext::terminals::TerminalsListResult;
use localixd_contracts::ids::TerminalId;
use proptest::prelude::*;
use serde_json::{Value, json};

use self::rig::{Kept, Rig, STRANGER};
use super::TERMINALS;
use crate::ConnId;
use crate::input::Ended;
use crate::io::{Bytes, TerminalEvent};
use crate::machine::Machine;

/// One step of a run.
#[derive(Debug, Clone)]
enum Op {
    Open(u64),
    Output(usize, Vec<u8>),
    Exit(usize),
    Attach(u64, usize, Option<u64>),
    Detach(u64, usize),
    Close(u64, usize),
    Leave(u64),
}

fn op() -> impl Strategy<Value = Op> {
    let conn = 1_u64..=3;
    let at = 0_usize..20;
    prop_oneof![
        (1_u64..=2).prop_map(Op::Open),
        (at.clone(), proptest::collection::vec(any::<u8>(), 1..40))
            .prop_map(|(at, bytes)| Op::Output(at, bytes)),
        at.clone().prop_map(Op::Exit),
        (conn.clone(), at.clone(), proptest::option::of(0_u64..200))
            .prop_map(|(conn, at, cursor)| Op::Attach(conn, at, cursor)),
        (conn.clone(), at.clone()).prop_map(|(conn, at)| Op::Detach(conn, at)),
        (1_u64..=2, at).prop_map(|(conn, at)| Op::Close(conn, at)),
        conn.prop_map(Op::Leave),
    ]
}

impl Rig {
    fn step(&mut self, op: Op) {
        match op {
            Op::Open(conn) => self.open(conn),
            Op::Output(at, bytes) => {
                let Some(at) = self.live(at) else { return };
                self.model[at].bytes.extend(&bytes);
                let id = self.model[at].id.clone().unwrap();
                let heard = TerminalEvent::Output(Bytes::new(bytes));
                self.terminals.heard(&mut self.world, &id, heard);
                assert_eq!(self.settle(), Vec::new());
            }
            Op::Exit(at) => {
                let Some(at) = self.live(at).filter(|at| !self.model[*at].ended) else {
                    return;
                };
                let kept = &mut self.model[at];
                (kept.ended, kept.gone) = (true, kept.closing);
                let id = kept.id.clone().unwrap();
                let ended = Ended {
                    code: Some(0),
                    signal: None,
                    stopped: false,
                };
                self.terminals
                    .heard(&mut self.world, &id, TerminalEvent::Exited(ended));
                assert_eq!(self.settle(), Vec::new());
            }
            Op::Attach(conn, at, cursor) => self.attach(conn, at, cursor),
            Op::Detach(conn, at) => {
                let Some(at) = self.live(at) else { return };
                self.model[at].attached.remove(&conn);
                let id = self.model[at].id.clone().unwrap();
                self.next.remove(&(conn, id.clone()));
                let said = self.call(
                    conn,
                    "_ai.localix/terminals/detach",
                    json!({"terminalId": id}),
                );
                assert!(said.is_ok());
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
                    kept.attached.remove(&conn);
                }
                self.next.retain(|(at, _), _| *at != conn);
            }
        }
    }

    fn open(&mut self, conn: u64) {
        let params = json!({"source": {"kind": "shell"}, "cwd": "/w", "cols": 80, "rows": 24});
        let said = self.call(conn, "_ai.localix/terminals/open", params);
        if self.model.iter().filter(|k| !k.gone).count() >= TERMINALS {
            return assert_eq!(said, Err(-32603), "at most {TERMINALS} terminals");
        }
        let id: TerminalId = serde_json::from_value(said.unwrap()["terminalId"].clone()).unwrap();
        self.next.insert((conn, id.clone()), 0);
        self.model.push(Kept {
            id: Some(id),
            attached: BTreeSet::from([conn]),
            ..Kept::default()
        });
    }

    fn attach(&mut self, conn: u64, at: usize, cursor: Option<u64>) {
        let Some(at) = self.live(at) else { return };
        let id = self.model[at].id.clone().unwrap();
        let params = json!({"terminalId": id, "cursor": cursor});
        let params = if cursor.is_none() {
            json!({"terminalId": id})
        } else {
            params
        };
        let total = u64::try_from(self.model[at].bytes.len()).unwrap();
        let from = cursor.unwrap_or(0).min(total);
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
        self.model[at].attached.insert(conn);
        self.next.insert((conn, id), from);
        let said = self
            .call(conn, "_ai.localix/terminals/attach", params)
            .unwrap();
        assert_eq!(said, json!({"cursor": from, "truncated": false}));
    }

    /// `list` from the owner's connection is what the model holds, and the stranger's is empty.
    fn listed(&mut self) {
        let said = self
            .call(1, "_ai.localix/terminals/list", Value::Null)
            .unwrap();
        let listed: TerminalsListResult = serde_json::from_value(said).unwrap();
        let expected: Vec<_> = (self.model.iter())
            .filter(|k| !k.gone && !k.closing)
            .map(|k| {
                (
                    k.id.clone().unwrap(),
                    u64::try_from(k.bytes.len()).unwrap(),
                    k.ended,
                )
            })
            .collect();
        let got: Vec<_> = (listed.terminals.iter())
            .map(|t| (t.terminal_id.clone(), t.cursor.get(), t.exited.is_some()))
            .collect();
        assert_eq!(got, expected);
        let said = self
            .call(STRANGER, "_ai.localix/terminals/list", Value::Null)
            .unwrap();
        assert_eq!(said["terminals"], json!([]));
    }
}

proptest! {
    #![proptest_config(ProptestConfig {
        rng_seed: proptest::test_runner::RngSeed::Fixed(32),
        cases: 256,
        ..ProptestConfig::default()
    })]

    #[test]
    fn terminals_keep_to_the_model(ops in proptest::collection::vec(op(), 0..80)) {
        let mut rig = Rig::new();
        for op in ops {
            rig.step(op);
        }
        rig.listed();
        prop_assert!(rig.terminals.count() <= TERMINALS);
    }
}

/// A shell source on a device without `terminals.shell` is no one's but its opener's; the owner's
/// grant does not allow it by default.
#[test]
fn the_owner_grant_does_not_allow_a_shell() {
    let grant = DeviceGrant::owner();
    assert_eq!(
        grant.decisions.of(Capability::TerminalsShell),
        Decision::Deny
    );
}

/// What a client sends stays closed (ACP: forward compatibility does not make request parameters
/// permissive): an open with a source of a kind the daemon does not know, or of a kind it knows
/// but not in its shape, is `-32602`, and the reason names the field; a known one is taken.
#[test]
fn an_unknown_source_kind_in_params_is_refused_naming_the_field() {
    use super::call::Call;
    use crate::route::{Family, Parsed};
    let open = |source: Value| {
        let params = json!({ "source": source, "cwd": "/code", "cols": 80, "rows": 24 });
        match Call::parse("_ai.localix/terminals/open", params) {
            Parsed::Mine(parsed) => parsed,
            Parsed::Other(_) => panic!("terminals/open is the family's"),
        }
    };
    for source in [
        json!({ "kind": "future-value" }),
        json!({ "kind": "harness" }),
        json!({ "kind": 1 }),
    ] {
        let error = open(source.clone()).unwrap_err();
        assert_eq!(i32::from(error.code), -32602, "{source}");
        let data = error.data.map_or_else(String::new, |data| data.to_string());
        assert!(data.contains("source"), "{source}: {data}");
    }
    assert!(open(json!({ "kind": "shell" })).is_ok());
}
