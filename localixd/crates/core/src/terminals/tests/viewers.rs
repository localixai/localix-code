//! Each connection viewing a terminal has its own view (V1, seeded): two viewers of one terminal
//! scroll, jump to a row, select, type and watch output in any order, and each one's frames are
//! held to a model of that viewer alone: the first row it is shown (pinned as output goes on, or
//! following the screen), the text of every row it is shown, and the row its selection is on.
//! What one does never moves the other.

use std::collections::BTreeMap;
use std::fmt::Write as _;

use localixd_contracts::ids::TerminalId;
use proptest::prelude::*;
use serde_json::{Value, json};

use super::rig::Rig;
use crate::io::{Bytes, TerminalEvent};

/// The terminal's size: few rows, so most of what is written is history.
const ROWS: u64 = 4;

#[derive(Debug, Clone)]
enum Op {
    /// The program writes this many more lines, `L000`, `L001`…
    Output(u64),
    Scroll(u64, i64),
    ScrollTo(u64, Option<u64>),
    /// The word on this row of those shown is selected, by a press and a drag.
    Select(u64, u64),
    Clear(u64),
    Type(u64),
}

fn op() -> impl Strategy<Value = Op> {
    let conn = 1_u64..=2;
    prop_oneof![
        3 => (1_u64..6).prop_map(Op::Output),
        3 => (conn.clone(), -8_i64..8).prop_map(|(c, by)| Op::Scroll(c, by)),
        1 => (conn.clone(), proptest::option::of(0_u64..30)).prop_map(|(c, r)| Op::ScrollTo(c, r)),
        2 => (conn.clone(), 0..ROWS).prop_map(|(c, y)| Op::Select(c, y)),
        1 => conn.clone().prop_map(Op::Clear),
        1 => conn.prop_map(Op::Type),
    ]
}

/// One viewer as the model has it: its pinned first row, and the line its selection is on.
#[derive(Debug, Default, Clone, Copy)]
struct Model {
    top: Option<u64>,
    selected: Option<u64>,
}

/// The first row of the screen once `lines` lines are written, each ending in a new line.
fn bottom(lines: u64) -> u64 {
    (lines + 1).saturating_sub(ROWS)
}

/// `method` from `conn` on the terminal, with `more` params, answered `{}`.
fn call(rig: &mut Rig, conn: u64, method: &str, id: &TerminalId, more: Value) {
    let mut params = json!({"terminalId": id});
    if let (Some(params), Value::Object(more)) = (params.as_object_mut(), more) {
        params.extend(more);
    }
    let said = rig.call(conn, &format!("_ai.localix/terminals/{method}"), params);
    assert_eq!(said, Ok(json!({})), "{method}");
}

/// What the run has: the rig, the terminal, the lines written, each viewer's model.
struct Run {
    rig: Rig,
    id: TerminalId,
    lines: u64,
    model: BTreeMap<u64, Model>,
}

impl Run {
    fn new() -> Self {
        let mut rig = Rig::new();
        let params = json!({"source": {"kind": "shell"}, "cwd": "/w", "cols": 20, "rows": ROWS});
        let said = rig.call(1, "_ai.localix/terminals/open", params).unwrap();
        let id: TerminalId = serde_json::from_value(said["terminalId"].clone()).unwrap();
        call(&mut rig, 2, "attach", &id, json!({}));
        let model = BTreeMap::from([(1, Model::default()), (2, Model::default())]);
        Self {
            rig,
            id,
            lines: 0,
            model,
        }
    }

    /// `op` done to the daemon and to the model.
    fn apply(&mut self, op: &Op) {
        let (rig, id, bottom) = (&mut self.rig, &self.id, bottom(self.lines));
        match *op {
            Op::Output(n) => {
                let text = (self.lines..self.lines + n).fold(String::new(), |mut text, at| {
                    let _ = write!(text, "L{at:03}\r\n");
                    text
                });
                let heard = TerminalEvent::Output(Bytes::new(text.into_bytes()));
                rig.terminals.heard(&mut rig.world, id, heard);
                assert_eq!(rig.settle(), Vec::new());
                self.lines += n;
            }
            Op::Scroll(conn, by) => {
                call(rig, conn, "scroll", id, json!({"by": by}));
                let viewer = self.model.get_mut(&conn).unwrap();
                let first = i64::try_from(viewer.top.unwrap_or(bottom)).unwrap();
                let row = u64::try_from(first + by).unwrap_or(0);
                viewer.top = Some(row).filter(|row| *row < bottom);
            }
            Op::ScrollTo(conn, row) => {
                let more = row.map_or_else(|| json!({}), |row| json!({"row": row}));
                call(rig, conn, "scrollTo", id, more);
                self.model.get_mut(&conn).unwrap().top = row.filter(|row| *row < bottom);
            }
            Op::Select(conn, y) => {
                let start = json!({"action": "start", "x": 0, "y": y});
                call(rig, conn, "select", id, json!({"select": start}));
                let extend = json!({"action": "extend", "x": 3, "y": y});
                call(rig, conn, "select", id, json!({"select": extend}));
                let viewer = self.model.get_mut(&conn).unwrap();
                viewer.selected = Some(viewer.top.unwrap_or(bottom) + y);
            }
            Op::Clear(conn) => {
                call(
                    rig,
                    conn,
                    "select",
                    id,
                    json!({"select": {"action": "clear"}}),
                );
                self.model.get_mut(&conn).unwrap().selected = None;
            }
            Op::Type(conn) => {
                let events = json!([{"type": "text", "text": "x"}]);
                call(rig, conn, "input", id, json!({"events": events}));
                self.model.get_mut(&conn).unwrap().top = None;
            }
        }
        self.rig.flush();
    }

    /// Every viewer's screen is its model's: the first row, each row's text, its selection.
    fn check(&self, op: &Op) {
        for (conn, viewer) in &self.model {
            let seen = &self.rig.seen[&(*conn, self.id.clone())];
            let first = viewer.top.unwrap_or(bottom(self.lines));
            assert_eq!(
                seen.offset, first,
                "the first row {conn} is shown, after {op:?}"
            );
            for y in 0..ROWS {
                let text = (seen.rows.get(&y).and_then(|spans| spans.first()))
                    .map_or("", |span| span.1.as_str());
                let line = first + y;
                let want = (line < self.lines).then(|| format!("L{line:03}"));
                assert_eq!(
                    text,
                    want.unwrap_or_default(),
                    "row {y} of {conn}, after {op:?}"
                );
                assert_eq!(
                    seen.selected.get(&y).copied(),
                    (viewer.selected == Some(line)).then_some((0, 3)),
                    "the selection of {conn} on row {y}, after {op:?}"
                );
            }
        }
    }
}

proptest! {
    #![proptest_config(ProptestConfig {
        rng_seed: proptest::test_runner::RngSeed::Fixed(43),
        cases: 96,
        ..ProptestConfig::default()
    })]

    #[test]
    fn each_viewer_keeps_its_own_view(ops in proptest::collection::vec(op(), 1..40)) {
        let mut run = Run::new();
        for op in &ops {
            run.apply(op);
            run.check(op);
        }
    }
}
