//! A viewer's own calls on what it is shown: what it selects is what it copies and no other
//! viewer's, a block its columns; its find's matches and count come in its frames alone, step up
//! and down, and are counted again as output comes; a cell's link is the address written there,
//! with the stretch it covers; a cell outside the rows shown, and a connection that does not view
//! the terminal, are refused with `-32602`, and a device that may not reach it with `-32003`.

use localixd_contracts::ids::TerminalId;
use serde_json::{Value, json};

use super::rig::{Rig, STRANGER};
use crate::io::{Bytes, TerminalEvent};

/// A rig with a shell terminal of 30 columns and 4 rows opened by connection 1, attached by 2,
/// and `text` written to it.
fn viewed(text: &str) -> (Rig, TerminalId) {
    let mut rig = Rig::new();
    let params = json!({"source": {"kind": "shell"}, "cwd": "/w", "cols": 30, "rows": 4});
    let said = rig.call(1, "_ai.localix/terminals/open", params).unwrap();
    let id: TerminalId = serde_json::from_value(said["terminalId"].clone()).unwrap();
    let attach = json!({"terminalId": id});
    assert_eq!(
        rig.call(2, "_ai.localix/terminals/attach", attach),
        Ok(json!({}))
    );
    let heard = TerminalEvent::Output(Bytes::new(text.as_bytes().to_vec()));
    rig.terminals.heard(&mut rig.world, &id, heard);
    assert_eq!(rig.settle(), Vec::new());
    rig.flush();
    (rig, id)
}

fn on(rig: &mut Rig, conn: u64, method: &str, id: &TerminalId, more: Value) -> Result<Value, i32> {
    let mut params = json!({"terminalId": id});
    if let (Some(params), Value::Object(more)) = (params.as_object_mut(), more) {
        params.extend(more);
    }
    let said = rig.call(conn, &format!("_ai.localix/terminals/{method}"), params);
    rig.flush();
    said
}

#[test]
fn what_a_viewer_selects_is_what_it_copies_and_no_other_viewers() {
    let (mut rig, id) = viewed("one two three");
    let word = json!({"select": {"action": "word", "x": 5, "y": 0}});
    assert_eq!(on(&mut rig, 1, "select", &id, word), Ok(json!({})));
    assert_eq!(
        on(&mut rig, 1, "copy", &id, json!({})),
        Ok(json!({"text": "two"}))
    );
    assert_eq!(
        on(&mut rig, 2, "copy", &id, json!({})),
        Ok(json!({})),
        "2 selected nothing"
    );
    assert_eq!(rig.seen[&(1, id.clone())].selected.get(&0), Some(&(4, 6)));
    assert_eq!(rig.seen[&(2, id.clone())].selected.get(&0), None);
    let all = json!({"select": {"action": "all"}});
    assert_eq!(on(&mut rig, 2, "select", &id, all), Ok(json!({})));
    let copied = on(&mut rig, 2, "copy", &id, json!({})).unwrap();
    assert_eq!(copied["text"], "one two three");
    let clear = json!({"select": {"action": "clear"}});
    assert_eq!(on(&mut rig, 1, "select", &id, clear), Ok(json!({})));
    assert_eq!(on(&mut rig, 1, "copy", &id, json!({})), Ok(json!({})));
}

#[test]
fn a_block_is_the_columns_between_its_corners_and_extends_as_a_block() {
    let (mut rig, id) = viewed("abcdef\r\nghijkl\r\nmnopqr");
    let block = json!({"select": {"action": "block", "x": 1, "y": 0}});
    assert_eq!(on(&mut rig, 1, "select", &id, block), Ok(json!({})));
    let extend = json!({"select": {"action": "extend", "x": 3, "y": 2}});
    assert_eq!(on(&mut rig, 1, "select", &id, extend), Ok(json!({})));
    let copied = on(&mut rig, 1, "copy", &id, json!({})).unwrap();
    assert_eq!(copied["text"], "bcd\nhij\nnop");
    let seen = &rig.seen[&(1, id.clone())].selected;
    assert_eq!(
        seen.values().collect::<Vec<_>>(),
        [&(1, 3), &(1, 3), &(1, 3)]
    );
    let start = json!({"select": {"action": "start", "x": 1, "y": 0}});
    assert_eq!(on(&mut rig, 1, "select", &id, start), Ok(json!({})));
    let extend = json!({"select": {"action": "extend", "x": 3, "y": 1}});
    assert_eq!(on(&mut rig, 1, "select", &id, extend), Ok(json!({})));
    let copied = on(&mut rig, 1, "copy", &id, json!({})).unwrap();
    assert_eq!(copied["text"], "bcdef\nghij", "a start extends as text");
}

#[test]
fn a_finds_count_comes_in_its_frames_and_follows_the_output() {
    let (mut rig, id) = viewed("ab\r\nxx");
    let query = json!({"find": {"type": "query", "text": "ab"}});
    assert_eq!(
        on(&mut rig, 1, "find", &id, query),
        Ok(json!({"at": 1, "total": 1}))
    );
    assert_eq!(rig.seen[&(1, id.clone())].found, Some((1, 1)));
    assert_eq!(
        rig.seen[&(2, id.clone())].found,
        None,
        "2 looks for nothing"
    );
    let heard = TerminalEvent::Output(Bytes::new(b"\r\nab".to_vec()));
    rig.terminals.heard(&mut rig.world, &id, heard);
    assert_eq!(rig.settle(), Vec::new());
    rig.flush();
    assert_eq!(
        rig.seen[&(1, id.clone())].found,
        Some((1, 2)),
        "counted again, the current match kept"
    );
    let close = json!({"find": {"type": "close"}});
    on(&mut rig, 1, "find", &id, close).unwrap();
    assert_eq!(rig.seen[&(1, id.clone())].found, None);
}

#[test]
fn a_viewers_find_is_its_own_and_steps_up_and_down() {
    let (mut rig, id) = viewed("ab\r\nAB\r\nab");
    let query = json!({"find": {"type": "query", "text": "ab"}});
    let found = on(&mut rig, 1, "find", &id, query).unwrap();
    assert_eq!(
        found,
        json!({"at": 3, "total": 3}),
        "case folded, the newest current"
    );
    assert_eq!(
        rig.seen[&(1, id.clone())].matches,
        vec![(0, 0, 1), (1, 0, 1), (2, 0, 1)]
    );
    assert_eq!(
        rig.seen[&(2, id.clone())].matches,
        vec![],
        "2 looks for nothing"
    );
    let next = json!({"find": {"type": "next"}});
    assert_eq!(
        on(&mut rig, 1, "find", &id, next),
        Ok(json!({"at": 2, "total": 3}))
    );
    let previous = json!({"find": {"type": "previous"}});
    let back = on(&mut rig, 1, "find", &id, previous.clone());
    assert_eq!(back, Ok(json!({"at": 3, "total": 3})));
    let around = on(&mut rig, 1, "find", &id, previous);
    assert_eq!(
        around,
        Ok(json!({"at": 1, "total": 3})),
        "around the bottom"
    );
    let case = json!({"find": {"type": "query", "text": "AB", "case": true}});
    assert_eq!(
        on(&mut rig, 1, "find", &id, case),
        Ok(json!({"at": 1, "total": 1}))
    );
    let close = json!({"find": {"type": "close"}});
    assert_eq!(
        on(&mut rig, 1, "find", &id, close),
        Ok(json!({"at": 0, "total": 0}))
    );
    assert_eq!(rig.seen[&(1, id.clone())].matches, vec![]);
}

#[test]
fn a_cells_link_is_the_address_written_there() {
    let (mut rig, id) = viewed("see https://example.com/x ok");
    let at = json!({"x": 8, "y": 0});
    let link = on(&mut rig, 2, "linkAt", &id, at).unwrap();
    let stretch = json!([{"y": 0, "from": 4, "to": 24}]);
    assert_eq!(
        link,
        json!({"uri": "https://example.com/x", "stretches": stretch})
    );
    assert_eq!(
        on(&mut rig, 2, "linkAt", &id, json!({"x": 1, "y": 0})),
        Ok(json!({}))
    );
}

#[test]
fn a_cell_outside_the_view_or_a_connection_not_viewing_is_refused() {
    let (mut rig, id) = viewed("x");
    let outside = json!({"select": {"action": "start", "x": 30, "y": 0}});
    assert_eq!(on(&mut rig, 1, "select", &id, outside), Err(-32602));
    let detach = json!({"terminalId": id});
    assert_eq!(
        rig.call(2, "_ai.localix/terminals/detach", detach),
        Ok(json!({}))
    );
    assert_eq!(
        on(&mut rig, 2, "copy", &id, json!({})),
        Err(-32602),
        "attach first"
    );
    assert_eq!(
        on(&mut rig, 2, "scroll", &id, json!({"by": -1})),
        Err(-32602)
    );
    assert_eq!(on(&mut rig, STRANGER, "copy", &id, json!({})), Err(-32003));
}
