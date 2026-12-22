//! What most of the family's tests begin with and do to a terminal: a rig with one shell open, its
//! program writing or ending, and what a connection was told of it.

use localixd_contracts::ids::TerminalId;
use serde_json::{Value, json};

use super::rig::Rig;
use crate::input::Ended;
use crate::io::{Bytes, TerminalEvent};

impl Rig {
    /// A rig with one shell terminal of `cols` by `rows` opened by connection 1, which views it.
    pub(super) fn shell(cols: u64, rows: u64) -> (Self, TerminalId) {
        let mut rig = Self::new();
        let params = json!({"source": {"kind": "shell"}, "cwd": "/w", "cols": cols, "rows": rows});
        let said = rig.call(1, "_ai.localix/terminals/open", params).unwrap();
        let id = serde_json::from_value(said["terminalId"].clone()).unwrap();
        rig.flush();
        (rig, id)
    }

    /// The program writes `bytes`, which answers nobody.
    pub(super) fn output(&mut self, id: &TerminalId, bytes: &[u8]) {
        assert_eq!(self.output_answers(id, bytes), Vec::new());
    }

    /// The program writes `bytes`: what was answered by it.
    pub(super) fn output_answers(
        &mut self,
        id: &TerminalId,
        bytes: &[u8],
    ) -> Vec<Result<Value, i32>> {
        let output = TerminalEvent::Output(Bytes::new(bytes.to_vec()));
        self.terminals.heard(&mut self.world, id, output);
        self.settle()
    }

    /// The program ends by itself with `code`: what was answered by it.
    pub(super) fn ends(&mut self, id: &TerminalId, code: i32) -> Vec<Result<Value, i32>> {
        let ended = Ended {
            code: Some(code),
            signal: None,
            stopped: false,
        };
        (self.terminals).heard(&mut self.world, id, TerminalEvent::Exited(ended));
        self.settle()
    }

    /// What `conn` was told of the program since the last time, as `(method's last word, params)`.
    pub(super) fn told(&mut self, conn: u64) -> Vec<(String, Value)> {
        let (theirs, rest) = std::mem::take(&mut self.events)
            .into_iter()
            .partition(|(to, ..)| *to == conn);
        self.events = rest;
        (theirs.into_iter())
            .map(|(_, method, mut params)| {
                params.as_object_mut().unwrap().remove("terminalId");
                (method.rsplit('/').next().unwrap().to_owned(), params)
            })
            .collect()
    }
}
