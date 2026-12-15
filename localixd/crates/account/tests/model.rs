//! The sign-in machine against the fake issuer: each flow once by hand, then a property (V1):
//! any sequence of what clients, the person, the network and time do keeps the machine's
//! promises (each call answered once, a browser page answered once, no port left open, what
//! clients are told is what it holds, `account.json` matches the state and the account signed
//! in as, never another account's profile, no secret in a log, an address only ever on the
//! issuer's origin).

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::unreachable,
    clippy::option_option,
    reason = "test code: a broken fixture is the test's failure (clippy.toml allows this in #[test] fns only)"
)]

#[path = "model/world.rs"]
mod world;

#[path = "model/dpop.rs"]
mod dpop;
#[path = "model/picture.rs"]
mod picture;
#[path = "model/profile.rs"]
mod profile;

use std::time::Duration;

use localixd_account::{Answer, Input, PageId, Refusal, Stored};
use localixd_conformance::issuer::{EMAIL, NAME, Profile};
use localixd_contracts::ext::account::{AuthEndedWhy, AuthHow, AuthState, NeedsLoginReason};
use localixd_contracts::wire::Open;
use proptest::prelude::*;
use world::{ISSUER, World};

fn state(world: &World) -> AuthState {
    match world.account.snapshot().state {
        Open::Known(state) => state,
        Open::Unknown(_) => unreachable!(),
    }
}

#[test]
fn a_browser_sign_in_ends_signed_in_and_kept() {
    let mut world = World::new(Ok(None));
    let call = world.begin(AuthHow::Browser);
    world.pump();
    let Some(Answer::Begun(begun)) = world.last(call) else {
        panic!("{:?}", world.answers)
    };
    assert!(begun.url.starts_with(&format!("{ISSUER}/authorize?")));
    assert_eq!(state(&world), AuthState::SigningIn);
    let page = world.browser(1).unwrap();
    world.pump();
    assert_eq!(state(&world), AuthState::SignedIn);
    assert_eq!(world.pages[&page][0].status, 200);
    assert!(world.ports.is_empty(), "the port closes");
    let Some(Some(stored)) = &world.saved else {
        panic!("kept")
    };
    assert_eq!(stored.subject, "person-1");
    assert!(stored.refresh_token.is_some());
    assert!(world.account.access_token().is_some());
    // The ID token names only `sub`: the email and the name come from UserInfo.
    assert_eq!(stored.email.as_deref(), Some(EMAIL));
    assert_eq!(stored.name.as_deref(), Some(NAME));
    assert_eq!(stored.email_verified, Some(true));
    let snapshot = world.account.snapshot();
    assert_eq!(snapshot.account.unwrap().email.as_deref(), Some(EMAIL));
    assert_eq!(snapshot.problem, None);
}

#[test]
fn a_code_sign_in_asks_again_at_once_and_holds_to_the_interval() {
    let mut world = World::new(Ok(None));
    let call = world.begin(AuthHow::Code);
    world.pump();
    let Some(Answer::Begun(begun)) = world.last(call).cloned() else {
        panic!()
    };
    let code = begun.user_code.unwrap();
    assert!(begun.url.contains(&code));
    // The fake answers at once (it does not hold): the next ask waits out the interval.
    let asked = |world: &World| {
        world
            .issuer
            .asked()
            .iter()
            .filter(|a| a.contains("device_code"))
            .count()
    };
    assert_eq!(asked(&world), 1);
    world.wait(Duration::from_secs(4));
    assert_eq!(asked(&world), 1);
    world.wait(Duration::from_secs(1));
    assert_eq!(asked(&world), 2);
    world.issuer.approve(&code);
    world.wait(Duration::from_secs(5));
    assert_eq!(state(&world), AuthState::SignedIn);
}

#[test]
fn a_begin_while_signed_in_is_refused_and_a_second_begin_joins() {
    let mut world = World::new(Ok(None));
    let first = world.begin(AuthHow::Code);
    let second = world.begin(AuthHow::Code);
    assert!(world.answers.is_empty(), "both wait for the address");
    world.pump();
    assert_eq!(world.last(first), world.last(second));
    let code = world.account.snapshot().attempt.unwrap().user_code.unwrap();
    world.issuer.approve(&code);
    world.wait(Duration::from_secs(5));
    let third = world.begin(AuthHow::Browser);
    assert_eq!(world.last(third), Some(&Answer::Refused(Refusal::SignedIn)));
}

#[test]
fn the_other_kind_replaces_and_cancel_ends() {
    let mut world = World::new(Ok(None));
    world.begin(AuthHow::Browser);
    world.pump();
    let browser = world.account.snapshot().attempt.unwrap();
    world.begin(AuthHow::Code);
    world.pump();
    let snapshot = world.account.snapshot();
    assert_ne!(
        snapshot.attempt.as_ref().unwrap().attempt_id,
        browser.attempt_id
    );
    assert_eq!(
        snapshot.ended, None,
        "a new attempt clears the last one's end"
    );
    assert!(world.ports.is_empty(), "the browser's port closed");
    let attempt = snapshot.attempt.unwrap().attempt_id;
    let call = world.call();
    world.feed(Input::Cancel {
        call,
        attempt: attempt.clone(),
    });
    assert_eq!(world.last(call), Some(&Answer::Cancelled));
    let again = world.call();
    world.feed(Input::Cancel {
        call: again,
        attempt,
    });
    assert_eq!(
        world.last(again),
        Some(&Answer::Refused(Refusal::UnknownAttempt))
    );
    assert_eq!(state(&world), AuthState::SignedOut);
    let ended = world.account.snapshot().ended.unwrap();
    assert_eq!(ended.why, Open::Known(AuthEndedWhy::Cancelled));
}

#[test]
fn a_page_from_elsewhere_changes_nothing() {
    let mut world = World::new(Ok(None));
    world.begin(AuthHow::Browser);
    world.pump();
    let attempt = world.account.snapshot().attempt.unwrap().attempt_id;
    let params = vec![
        ("code".to_owned(), "x".to_owned()),
        ("state".to_owned(), "forged".to_owned()),
    ];
    world.feed(Input::Callback {
        attempt,
        page: PageId(9),
        params,
    });
    assert_eq!(world.pages[&PageId(9)][0].status, 400);
    assert_eq!(state(&world), AuthState::SigningIn);
}

#[test]
fn a_refused_refresh_needs_a_login_and_a_changed_issuer_too() {
    let stored = Stored::from_bytes(
        br#"{"version":2,"issuer":"http://127.0.0.1:9","subject":"s","refreshToken":"gone","dpopKey":"BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc"}"#,
    )
    .unwrap();
    let mut world = World::new(Ok(Some(stored.clone())));
    assert_eq!(
        world.account.next_due(),
        Some(world.now),
        "refreshed at once"
    );
    world.wait(Duration::ZERO);
    assert_eq!(state(&world), AuthState::NeedsLogin);
    let snapshot = world.account.snapshot();
    assert_eq!(
        snapshot.reason,
        Some(Open::Known(NeedsLoginReason::RefreshRefused))
    );
    assert_eq!(world.saved.clone().unwrap().unwrap().refresh_token, None);
    let elsewhere = Stored {
        issuer: "https://elsewhere.example".to_owned(),
        ..stored
    };
    let world = World::new(Ok(Some(elsewhere)));
    let reason = world.account.snapshot().reason;
    assert_eq!(reason, Some(Open::Known(NeedsLoginReason::IssuerChanged)));
}

#[test]
fn a_sign_out_with_the_issuer_down_still_signs_out_and_says_so() {
    let mut world = World::new(Ok(None));
    world.begin(AuthHow::Browser);
    world.pump();
    world.browser(1);
    world.pump();
    world.issuer.go_down();
    let call = world.call();
    world.feed(Input::SignOut(call));
    assert_eq!(state(&world), AuthState::SignedOut);
    assert_eq!(world.saved, Some(None));
    world.pump();
    let Some(Answer::SignedOut(result)) = world.last(call) else {
        panic!()
    };
    assert!(!result.revoked);
    assert!(
        result
            .message
            .as_deref()
            .unwrap()
            .contains("could not be reached")
    );
}

#[test]
fn an_unreadable_file_is_a_problem_not_a_sign_in() {
    let world = World::new(Err("not JSON".to_owned()));
    let snapshot = world.account.snapshot();
    assert_eq!(snapshot.state, Open::Known(AuthState::SignedOut));
    assert!(snapshot.problem.unwrap().contains("not JSON"));
}

#[derive(Debug, Clone)]
enum Op {
    Begin(AuthHow),
    Cancel,
    CancelOther,
    SignOut,
    Browser,
    Forged,
    Approve,
    Deny,
    RefuseRefresh,
    Profile(Profile),
    Down,
    Pump,
    Wait(u64),
}

fn op() -> impl Strategy<Value = Op> {
    prop_oneof![
        prop_oneof![Just(AuthHow::Browser), Just(AuthHow::Code)].prop_map(Op::Begin),
        Just(Op::Cancel),
        Just(Op::CancelOther),
        Just(Op::SignOut),
        Just(Op::Browser),
        Just(Op::Forged),
        Just(Op::Approve),
        Just(Op::Deny),
        Just(Op::RefuseRefresh),
        prop_oneof![
            Just(Profile::Given),
            Just(Profile::Other),
            Just(Profile::Down)
        ]
        .prop_map(Op::Profile),
        Just(Op::Down),
        Just(Op::Pump),
        (0_u64..4_000).prop_map(Op::Wait),
    ]
}

#[path = "model/promises.rs"]
mod promises;

proptest! {
    #![proptest_config(ProptestConfig::with_cases(256))]
    #[test]
    fn any_run_keeps_the_promises(ops in proptest::collection::vec(op(), 1..40)) {
        promises::run(&ops);
    }
}
