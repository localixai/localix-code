//! The terminals family against a simple model of it (V1, seeded): which connections view which
//! terminal. The screen each viewer keeps from the frames it was sent, the rows that changed
//! applied over the last, is always the screen drawn whole anew, whatever the program wrote
//! (text, colours, wide characters, the other screen, held frames, any bytes); a program's end
//! is the last thing its viewers hear of it; one whose device may not reach a terminal hears
//! nothing and is refused (S1); a connection leaving only stops viewing (D6); at most
//! [`TERMINALS`] run, or the limits `daemon.toml` gives, an ended one let go of for a new one
//! (`room.rs`); `list` says what the model holds;
//! every call is answered once; a cleared terminal's viewers keep its screen; a settled wait
//! ends once, as its rule says; a line read unseen is told once per change (`settle_steps.rs`).

mod agents;
mod follow;
mod home;
mod input;
mod lossless;
mod reads;
mod regrant;
mod rig;
mod room;
mod said;
mod settle_steps;
mod settled;
mod shell_rig;
mod sign_in;
mod steps;
mod view_calls;
mod viewers;

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use proptest::prelude::*;
use serde_json::{Value, json};

use self::rig::Rig;
use self::steps::op;
use super::{TERMINALS, TerminalLimits};

proptest! {
    #![proptest_config(ProptestConfig {
        rng_seed: proptest::test_runner::RngSeed::Fixed(32),
        cases: 256,
        ..ProptestConfig::default()
    })]

    #[test]
    fn terminals_keep_to_the_model(ops in proptest::collection::vec(op(), 0..60)) {
        let mut rig = Rig::new();
        for op in ops {
            rig.step(op);
            rig.screens_agree();
        }
        rig.listed();
        prop_assert!(rig.terminals.count() <= TERMINALS);
    }
}

/// A shell source on a device without `terminals.shell` is no one's but its opener's; the owner
/// profile does not allow it, and the person at this machine, unlisted, does.
#[test]
fn the_owner_grant_does_not_allow_a_shell_and_this_machine_does() {
    assert_eq!(
        DeviceGrant::owner()
            .decisions
            .of(Capability::TerminalsShell),
        Decision::Deny
    );
    assert_eq!(
        DeviceGrant::local()
            .decisions
            .of(Capability::TerminalsShell),
        Decision::Allow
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

/// The limits `daemon.toml` gives hold: how many may be open at once, and the rows of history
/// each keeps.
#[test]
fn the_limits_given_hold_how_many_are_open_and_the_history_each_keeps() {
    use crate::io::{Bytes, TerminalEvent};
    use localixd_contracts::ids::TerminalId;
    use localixd_vt::Engine;
    let mut rig = Rig::new();
    rig.terminals.limit(TerminalLimits {
        open: 2,
        history_lines: 100,
        history_bytes: 1 << 20,
    });
    let params = json!({"source": {"kind": "shell"}, "cwd": "/w", "cols": 20, "rows": 4});
    let first = rig
        .call(1, "_ai.localix/terminals/open", params.clone())
        .unwrap();
    assert!(
        rig.call(1, "_ai.localix/terminals/open", params.clone())
            .is_ok()
    );
    assert_eq!(
        rig.call(1, "_ai.localix/terminals/open", params),
        Err(-32015),
        "at most 2"
    );
    let id: TerminalId = serde_json::from_value(first["terminalId"].clone()).unwrap();
    let lines = Bytes::new("x\r\n".repeat(5000).into_bytes());
    rig.terminals
        .heard(&mut rig.world, &id, TerminalEvent::Output(lines));
    let kept = rig.terminals.open[0].screen.scrollbar().total;
    assert!(kept < 1100, "{kept} rows kept, within a page of 100");
}
