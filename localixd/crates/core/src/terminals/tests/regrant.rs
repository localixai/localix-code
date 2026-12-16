//! A grant changed under a viewer (B7): a connection whose device may no longer reach a terminal
//! (a shell its device lost) hears none of its frames from then on, as every frame is sent only
//! to the viewers that may reach it now.

use localixd_contracts::access::{Decision, Decisions, DeviceGrant};
use localixd_contracts::ids::{DeviceId, TerminalId};
use serde_json::json;

use super::rig::Rig;
use crate::ConnId;
use crate::io::{Bytes, TerminalEvent};

fn output(rig: &mut Rig, id: &TerminalId, bytes: &[u8]) {
    let heard = TerminalEvent::Output(Bytes::new(bytes.to_vec()));
    rig.terminals.heard(&mut rig.world, id, heard);
    assert_eq!(rig.settle(), Vec::new());
    rig.flush();
}

#[test]
fn a_viewer_that_lost_its_reach_stops_seeing_the_terminal() {
    let mut rig = Rig::new();
    let params = json!({"source": {"kind": "shell"}, "cwd": "/w", "cols": 20, "rows": 5});
    let said = rig.call(1, "_ai.localix/terminals/open", params).unwrap();
    let id: TerminalId = serde_json::from_value(said["terminalId"].clone()).unwrap();
    rig.flush();
    let attach = json!({"terminalId": id});
    assert_eq!(
        rig.call(2, "_ai.localix/terminals/attach", attach),
        Ok(json!({}))
    );
    let attached = rig.frames.len();
    output(&mut rig, &id, b"one\r\n");
    assert!(
        rig.frames.len() >= attached + 2,
        "both viewers see the program's output"
    );
    let none = DeviceGrant {
        device: DeviceId::try_from("phone".to_owned()).unwrap(),
        decisions: Decisions::all(Decision::Deny),
        ..DeviceGrant::owner()
    };
    rig.world.peers.regrant(ConnId::new(2), none);
    let narrowed = rig.frames.len();
    output(&mut rig, &id, b"two\r\n");
    assert_eq!(rig.frames.len(), narrowed + 1, "the opener alone sees more");
}

/// "a device whose grant now refuses the person's shell (lowered to `viewer`, say) has its open
/// shell closed; one still allowed keeps it" (B7)
#[test]
fn a_shell_whose_opener_is_refused_it_now_is_closed() {
    use crate::Effect;
    use crate::io::TerminalCall;
    let mut rig = Rig::new();
    let params = json!({"source": {"kind": "shell"}, "cwd": "/w", "cols": 20, "rows": 5});
    let said = rig.call(1, "_ai.localix/terminals/open", params).unwrap();
    let id: TerminalId = serde_json::from_value(said["terminalId"].clone()).unwrap();
    rig.flush();
    let closes = |rig: &mut Rig| {
        let out = std::mem::take(&mut rig.world.out);
        out.iter()
            .filter(
                |effect| matches!(effect, Effect::Terminal(TerminalCall::Close(of)) if *of == id),
            )
            .count()
    };
    rig.terminals
        .regranted(&mut rig.world, &[DeviceGrant::local()]);
    assert_eq!(closes(&mut rig), 0, "still allowed: it stays");
    let viewer = DeviceGrant {
        decisions: Decisions::all(Decision::Deny),
        ..DeviceGrant::local()
    };
    rig.terminals.regranted(&mut rig.world, &[viewer]);
    assert_eq!(closes(&mut rig), 1, "refused now: its shell closes");
}
