//! The steps of the terminals family's model that read a terminal as an agent does (`steps.rs`
//! runs them): a settled wait, answered once and as its rule says whatever the program writes
//! while it waits; and how the terminal takes typing, a line read unseen told to each viewer once
//! per change.

use std::collections::BTreeSet;

use serde_json::json;

use super::rig::Rig;
use crate::io::{Bytes, Foreground, TerminalEvent, Typing};

impl Rig {
    /// A settled wait from `conn` on the live terminal `at`, for the text `zz` or for none, with
    /// `bytes` written while it waits: answered once, met as its end says.
    pub(super) fn settled_wait(&mut self, conn: u64, at: usize, text: bool, bytes: Vec<u8>) {
        let Some(at) = self.live(at) else { return };
        let id = self.model[at].id.clone().unwrap();
        let mut until = json!({"kind": "settled"});
        if text {
            until["text"] = json!("zz");
        }
        let params = json!({"terminalId": id, "for": until, "timeoutMs": 2000});
        let mut answers = self.send(conn, "_ai.localix/terminals/wait", params);
        let (closing, ended) = (self.model[at].closing, self.model[at].ended);
        if closing {
            return assert_eq!(
                answers,
                [Err(-32602)],
                "a terminal being closed is not there"
            );
        }
        if !ended && answers.is_empty() {
            let output = TerminalEvent::Output(Bytes::new(bytes));
            self.terminals.heard(&mut self.world, &id, output);
            answers.extend(self.settle());
        }
        answers.extend(self.flush_answers());
        let [Ok(said)] = answers.as_slice() else {
            panic!("a settled wait is answered once: {answers:?}");
        };
        let met = match said["until"].as_str() {
            Some("matched") => text,
            Some("running" | "deadline") => false,
            Some("exited" | "finished" | "asking" | "settled") => !text,
            other => panic!("{other:?} is not how a settled wait ends"),
        };
        assert_eq!(said["met"], json!(met), "{said}");
        if ended {
            assert_eq!(*said, json!({"met": !text, "exit": 0, "until": "exited"}));
        }
    }

    /// The system says how the running terminal `at` takes typing (none: it does not say): its
    /// viewers hear `secret` once when a line read unseen starts or stops, and never else.
    pub(super) fn typing(&mut self, at: usize, hidden: Option<bool>) {
        let Some(at) = self.live(at).filter(|at| !self.model[*at].ended) else {
            return;
        };
        let id = self.model[at].id.clone().unwrap();
        let typing = hidden.map(|hidden| Typing {
            shown: !hidden,
            by_line: true,
        });
        let front = Foreground {
            pid: 7,
            argv: vec!["sh".to_owned()],
            cwd: None,
            typing,
        };
        let before = self.events.len();
        self.terminals
            .heard(&mut self.world, &id, TerminalEvent::Foreground(front));
        assert_eq!(self.settle(), Vec::new());
        let told: BTreeSet<(u64, Option<bool>)> = (self.events[before..].iter())
            .filter(|(_, method, _)| method == "_ai.localix/terminals/secret")
            .map(|(conn, _, params)| (*conn, params["reading"].as_bool()))
            .collect();
        let reading = hidden == Some(true);
        let kept = &mut self.model[at];
        let expected: BTreeSet<(u64, Option<bool>)> = if reading == (kept.hidden == Some(true)) {
            BTreeSet::new()
        } else {
            (kept.viewers.iter())
                .map(|conn| (*conn, Some(reading)))
                .collect()
        };
        kept.hidden = hidden;
        assert_eq!(told, expected, "told once per change, to each viewer");
    }
}
