//! The terminals family against a simple model of it (V1, seeded): which connections view which
//! terminal. The screen each viewer keeps from the frames it was sent, the rows that changed
//! applied over the last, is always the screen drawn whole anew, whatever the program wrote
//! (text, colours, wide characters, the other screen, held frames, any bytes); a program's end
//! is the last thing its viewers hear of it; one whose device may not reach a terminal hears
//! nothing and is refused (S1); a connection leaving only stops viewing (D6); at most
//! [`TERMINALS`] are open; `list` says what the model holds; every call is answered once.

mod input;
mod lossless;
mod rig;
mod steps;
mod view_calls;
mod viewers;

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use proptest::prelude::*;
use serde_json::{Value, json};

use self::rig::Rig;
use self::steps::op;
use super::TERMINALS;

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
