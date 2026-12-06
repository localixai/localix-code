//! A sign-in cancelled before its harness is ready: the call queued while the harness starts is
//! dropped and never sent, and the client is answered `-32800`; once the harness is ready, a
//! cancel withdraws what it was sent (`ToHarness::Withdraw`). Through the core in process:
//! `crates/core/tests/cancel.rs`.

use super::*;

const CANCELLED: i32 = -32800;

fn from(req: u64) -> Caller {
    Caller {
        conn: ConnId::new(1),
        req: ReqId::new(req),
    }
}

#[test]
fn a_sign_in_cancelled_while_its_harness_starts_is_never_sent() {
    let mut world = world();
    let mut auth = Auth;
    call(
        &mut auth,
        &mut world,
        5,
        "auth/login",
        json!({ "methodId": "browser" }),
    );
    call(&mut auth, &mut world, 6, "auth/status", json!({}));
    world.cancel_passed(from(5));
    let answered = world.out.iter().find_map(|effect| {
        let Effect::Client(_, ToClient::Answer { req, result }) = effect else {
            return None;
        };
        let error = result.as_ref().err().filter(|_| req.get() == 5)?;
        Some(i32::from(error.code))
    });
    assert_eq!(answered, Some(CANCELLED));
    let (_, sent) = started(&mut world, json!({}));
    let methods: Vec<&str> = (sent.iter())
        .filter_map(|frame| {
            let ToHarness::Request { method, .. } = frame else {
                return None;
            };
            Some(*method)
        })
        .collect();
    assert_eq!(
        methods,
        ["auth/status"],
        "the cancelled call never went out"
    );
    assert!(
        !sent
            .iter()
            .any(|frame| matches!(frame, ToHarness::Withdraw(_)))
    );
}

#[test]
fn a_sign_in_cancelled_once_sent_is_withdrawn_from_its_harness() {
    let mut world = world();
    let mut auth = Auth;
    call(
        &mut auth,
        &mut world,
        5,
        "auth/login",
        json!({ "methodId": "browser" }),
    );
    let (conn, sent) = started(&mut world, json!({}));
    let [ToHarness::Request { ask, .. }] = sent.as_slice() else {
        panic!("not one request: {sent:?}");
    };
    world.cancel_passed(from(5));
    let withdrawn: Vec<_> = (world.out.iter())
        .filter_map(|effect| {
            let Effect::Harness(to, ToHarness::Withdraw(ask)) = effect else {
                return None;
            };
            Some((*to, *ask))
        })
        .collect();
    assert_eq!(withdrawn, [(conn, *ask)]);
    assert!(!world.asks.contains_key(ask), "its wait is forgotten");
}
