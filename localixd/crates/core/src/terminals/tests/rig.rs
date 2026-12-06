//! The run's rig: the terminals family with three connections and a shell, each effect it made
//! taken (a folder read answered with its real path, each output held to the model), and the
//! model of what each terminal wrote and who is attached.

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::access::{Decision, Decisions, DeviceGrant};
use localixd_contracts::ext::terminals::TerminalOutput;
use localixd_contracts::frame::{ReqId, ToClient};
use localixd_contracts::ids::{DeviceId, TerminalId};
use serde_json::Value;

use super::super::{Call, Terminals};
use crate::effect::Effect;
use crate::harnesses::{Launch, Pool};
use crate::io::{FolderRead, ReadAnswer, TerminalCall};
use crate::machine::{self, Caller, Machine, Reply};
use crate::route::{Family, Parsed};
use crate::{ConnId, World};

/// Connections 1 and 2 are the owner's device; 3 is a device allowed nothing.
pub(super) const STRANGER: u64 = 3;

/// A terminal as the model has it.
#[derive(Debug, Default)]
pub(super) struct Kept {
    pub(super) id: Option<TerminalId>,
    pub(super) bytes: Vec<u8>,
    pub(super) attached: BTreeSet<u64>,
    pub(super) ended: bool,
    pub(super) closing: bool,
    pub(super) gone: bool,
}

pub(super) struct Rig {
    pub(super) terminals: Terminals,
    pub(super) world: World,
    pub(super) model: Vec<Kept>,
    /// The `seq` each connection next hears of each terminal, while attached.
    pub(super) next: BTreeMap<(u64, TerminalId), u64>,
    pub(super) req: u64,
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
        };
        for (conn, grant) in [
            (1, DeviceGrant::owner()),
            (2, DeviceGrant::owner()),
            (3, stranger),
        ] {
            world.peers.open(ConnId::new(conn), grant);
            world
                .peers
                .initialized(ConnId::new(conn), crate::Speaks::Extension);
        }
        let shell = Launch {
            argv: vec!["/bin/sh".to_owned()],
            env: BTreeMap::new(),
        };
        Self {
            terminals: Terminals::new(Some(shell)),
            world,
            model: Vec::new(),
            next: BTreeMap::new(),
            req: 0,
        }
    }

    /// Makes `method` from `conn`; answers its folder read; checks what was sent; gives its answer.
    pub(super) fn call(&mut self, conn: u64, method: &str, params: Value) -> Result<Value, i32> {
        self.req += 1;
        let Parsed::Mine(Ok(call)) = Call::parse(method, params) else {
            panic!("{method} does not parse");
        };
        let from = Caller {
            conn: ConnId::new(conn),
            req: ReqId::new(self.req),
        };
        self.terminals.call(&mut self.world, from, call);
        let answers = self.settle();
        assert_eq!(answers.len(), 1, "{method} answered once");
        answers.into_iter().next().unwrap()
    }

    /// Takes every effect: a folder read is answered with its real path, each output heard is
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
                    Effect::Read(ask, _) => {
                        let waiting = self.world.asks.remove(&ask).unwrap().waiting;
                        let machine::Waiting::Terminals(waiting) = waiting else {
                            panic!()
                        };
                        let read = ReadAnswer::Folder(FolderRead::Real("/real/w".to_owned()));
                        self.terminals
                            .answered(&mut self.world, waiting, Reply::Read(read));
                    }
                    Effect::Client(_, ToClient::Answer { result, .. }) => {
                        answers.push(result.map_err(|error| i32::from(error.code)));
                    }
                    Effect::Client(conn, ToClient::Notify { method, params }) => {
                        self.heard(conn, method, params);
                    }
                    Effect::Terminal(TerminalCall::Open(open)) => assert_eq!(open.cwd, "/real/w"),
                    _ => {}
                }
            }
        }
        answers
    }

    pub(super) fn heard(&mut self, conn: ConnId, method: &str, params: Value) {
        let conn = (1..=3).find(|n| ConnId::new(*n) == conn).unwrap();
        assert_ne!(
            conn, STRANGER,
            "a device that may not reach a terminal hears nothing of it"
        );
        if method != "_ai.localix/terminals/output" {
            return;
        }
        let output: TerminalOutput = serde_json::from_value(params).unwrap();
        let kept = self
            .model
            .iter()
            .find(|k| k.id.as_ref() == Some(&output.terminal_id))
            .unwrap();
        assert!(
            kept.attached.contains(&conn),
            "only an attached connection hears"
        );
        let next = self
            .next
            .get_mut(&(conn, output.terminal_id.clone()))
            .unwrap();
        let seq = output.seq.get();
        assert_eq!(seq, *next, "no gap and no byte twice");
        let data = output.data.as_bytes();
        let from = usize::try_from(seq).unwrap();
        assert_eq!(data, &kept.bytes[from..from + data.len()]);
        *next += u64::try_from(data.len()).unwrap();
    }

    pub(super) fn live(&self, at: usize) -> Option<usize> {
        let live: Vec<usize> = (0..self.model.len())
            .filter(|i| !self.model[*i].gone)
            .collect();
        (!live.is_empty()).then(|| live[at % live.len()])
    }
}
