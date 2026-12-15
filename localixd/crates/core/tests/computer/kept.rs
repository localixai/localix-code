//! LXD-043 B4-B5: what using the computer leaves behind and who reaches it. Nothing of it is
//! written to the store (a permit lives in memory only); its log lines name only a reason, ids
//! and the app's bundle id, never a tool call, a screen, input or the clipboard (S7); the
//! component is asked to begin and to end a permit and nothing else; and a plain request on the
//! local socket (`local`'s built-in grant) or any other method never asks it anything.

use localixd_contracts::access::DeviceGrant;
use localixd_core::Input;
use localixd_core::computer::{ComputerCall, ComputerEvent};
use serde_json::json;

use crate::kit::{began, begin, call, granted, hello, machine, turning};

/// The fields a computer log line may carry.
const FIELDS: [&str; 6] = ["permit", "device", "session", "app", "reason", "version"];

#[test]
fn nothing_is_stored_and_the_log_says_only_reasons_and_ids() {
    let mut rig = machine(hello());
    let phone = rig.client_with(granted("phone"));
    let (session, _) = turning(&mut rig, phone);
    rig.store_held = Some(Vec::new());
    let permit = began(&mut rig, phone, begin(&session, "secret-tool-call", true)).unwrap();
    rig.feed(Input::Computer(ComputerEvent::Touched));
    rig.feed(Input::Computer(ComputerEvent::Ended {
        permit,
        relocked: true,
    }));
    call(
        &mut rig,
        phone,
        "_ai.localix/computer/begin",
        begin(&session, "t-2", true),
    )
    .unwrap_err();
    assert!(
        rig.store_held.as_ref().unwrap().is_empty(),
        "no write of any permit"
    );
    let lines: Vec<_> = rig
        .logs
        .iter()
        .filter(|line| line.event.starts_with("computer."))
        .collect();
    assert!(lines.len() >= 3, "begin, end and the refusal are said");
    for line in lines {
        for (name, value) in &line.fields {
            assert!(FIELDS.contains(name), "{} says {name}", line.event);
            assert!(
                !value.contains("secret-tool-call"),
                "{} says the tool call",
                line.event
            );
        }
    }
}

/// The asks of the port: exhaustive, so a new kind of ask is a decision made here.
fn kind(call: &ComputerCall) -> &'static str {
    match call {
        ComputerCall::Begin { .. } => "begin",
        ComputerCall::End { .. } => "end",
    }
}

#[test]
fn the_component_is_asked_to_begin_and_end_and_by_no_other_door() {
    let mut rig = machine(hello());
    let local = rig.client_with(DeviceGrant::local());
    let (session, _) = turning(&mut rig, local);
    for (method, params) in [
        ("_ai.localix/computer/begin", begin(&session, "t-1", false)),
        ("_ai.localix/terminals/list", json!({})),
        ("_ai.localix/files/list", json!({ "path": crate::rig::CWD })),
        (
            "session/prompt",
            json!({ "sessionId": session, "prompt": [{ "type": "text", "text": "unlock the screen" }] }),
        ),
    ] {
        rig.request(local, method, params);
    }
    assert!(
        rig.computer.is_empty(),
        "local's built-in grant and the other calls ask nothing"
    );
    let phone = rig.client_with(granted("phone"));
    let (mine, _) = turning(&mut rig, phone);
    let permit = began(&mut rig, phone, begin(&mine, "t-1", false)).unwrap();
    call(
        &mut rig,
        phone,
        "_ai.localix/computer/end",
        json!({ "version": 1, "permitId": permit }),
    )
    .unwrap();
    let kinds: Vec<_> = rig.computer.iter().map(kind).collect();
    assert_eq!(kinds, ["begin", "end"]);
}
