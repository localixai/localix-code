//! One run of the property: the operations applied, the promises checked after each, and the
//! last ones (every call and page answered once) once the network has answered everything.

use std::time::Duration;

use localixd_account::{Answer, Input, PageId};
use localixd_contracts::ext::account::{AttemptId, AuthState};
use localixd_contracts::wire::Open;

use localixd_conformance::issuer::claims;

use super::Op;
use super::world::{ISSUER, RELAY, World};

pub(crate) fn run(ops: &[Op]) {
    let mut world = World::new(Ok(None));
    let mut pages = 0_u64;
    let mut calls = Vec::new();
    for op in ops {
        apply(&mut world, op, &mut pages, &mut calls);
        promises(&world);
    }
    world.pump();
    promises(&world);
    for call in &calls {
        let answered = world.answers.get(call).map_or(0, Vec::len);
        assert_eq!(
            answered, 1,
            "{call:?} answered {answered} times: {:?}",
            world.answers
        );
    }
    for (page, shown) in &world.pages {
        assert_eq!(shown.len(), 1, "{page:?} shown {shown:?}");
    }
}

fn apply(world: &mut World, op: &Op, pages: &mut u64, calls: &mut Vec<localixd_account::CallId>) {
    let attempt = world.account.snapshot().attempt;
    match op {
        Op::Begin(how) => calls.push(world.begin(*how)),
        Op::Cancel | Op::CancelOther => {
            let call = world.call();
            let which = match (op, attempt) {
                (Op::Cancel, Some(attempt)) => attempt.attempt_id,
                _ => AttemptId::from_bytes([0xee; 16]),
            };
            world.feed(Input::Cancel {
                call,
                attempt: which,
            });
            calls.push(call);
        }
        Op::SignOut => {
            let call = world.call();
            world.feed(Input::SignOut(call));
            calls.push(call);
        }
        Op::Browser => {
            *pages += 1;
            world.browser(*pages);
        }
        Op::Forged => {
            if let Some(attempt) = attempt {
                *pages += 1;
                let params = vec![
                    ("code".to_owned(), "code-x".to_owned()),
                    ("state".to_owned(), "x".to_owned()),
                ];
                world.feed(Input::Callback {
                    attempt: attempt.attempt_id,
                    page: PageId(*pages),
                    params,
                });
            }
        }
        Op::Approve | Op::Deny => {
            if let Some(code) = attempt.and_then(|attempt| attempt.user_code) {
                if matches!(op, Op::Approve) {
                    world.issuer.approve(&code);
                } else {
                    world.issuer.deny(&code);
                }
            }
        }
        Op::RefuseRefresh => world.issuer.refuse_refresh(),
        Op::Profile(profile) => world.issuer.profile(*profile),
        Op::Down => world.issuer.go_down(),
        Op::Pump => world.pump(),
        Op::Wait(seconds) => world.wait(Duration::from_secs(*seconds)),
    }
}

#[expect(
    clippy::cognitive_complexity,
    reason = "over the limit when the lint came (2026-12-23); split when it next changes"
)]
fn promises(world: &World) {
    let snapshot = world.account.snapshot();
    let Open::Known(state) = snapshot.state.clone() else {
        panic!("a known state")
    };
    // What clients were told last is what the machine holds, and no two tellings repeat.
    if let Some(last) = world.told.last() {
        assert_eq!(last, &snapshot);
    }
    for pair in world.told.windows(2) {
        assert_ne!(pair[0], pair[1]);
    }
    // The state's shape.
    match state {
        AuthState::SignedIn => {
            assert!(
                snapshot.account.is_some()
                    && snapshot.attempt.is_none()
                    && snapshot.reason.is_none()
            );
            let kept = world.saved.clone().flatten().expect("a sign-in is kept");
            assert!(kept.refresh_token.is_some());
            // The file holds the account signed in as, whatever profile was read, and never
            // another account's.
            let account = snapshot.account.clone().unwrap_or_else(|| unreachable!());
            assert_eq!(kept.account(), account);
            assert_eq!(account.subject, "person-1");
        }
        AuthState::NeedsLogin => {
            assert!(snapshot.account.is_some() && snapshot.reason.is_some());
            let kept = world.saved.clone().flatten().expect("the account is kept");
            assert!(kept.refresh_token.is_none());
        }
        AuthState::SigningIn | AuthState::SignedOut => {
            assert!(matches!(world.saved, None | Some(None)) || snapshot.reason.is_some());
        }
    }
    relay(world, state);
    // A port is open only for a browser attempt.
    assert!(world.ports.len() <= 1);
    if let Some(attempt) = &snapshot.attempt {
        assert!(attempt.url.starts_with(ISSUER), "{}", attempt.url);
    }
    let browser_waits = world.ports.keys().all(|port| {
        snapshot.state == Open::Known(AuthState::SigningIn)
            && world
                .account
                .snapshot()
                .attempt
                .is_none_or(|attempt| &attempt.attempt_id == port)
    });
    assert!(browser_waits, "a port left open: {:?}", world.ports);
    // Every address handed to a client is the issuer's.
    for answer in world.answers.values().flatten() {
        if let Answer::Begun(begun) = answer {
            assert!(begun.url.starts_with(ISSUER));
        }
    }
    // No secret in what the machine logs.
    for line in &world.log {
        for secret in ["refresh-", "access-", "device-", "eyJ", "code_verifier"] {
            assert!(!line.contains(secret), "{secret} in {line}");
        }
    }
}

/// The relay's token: what the shell was told last is what the machine holds, it is held only
/// signed in, it is for the relay and the account signed in as, and one refresh token is never
/// spent by two requests at once.
fn relay(world: &World, state: AuthState) {
    let held = world.account.relay_token();
    assert_eq!(world.relay.last().cloned().flatten().as_ref(), held);
    for pair in world.relay.windows(2) {
        assert_ne!(pair[0], pair[1]);
    }
    if let Some(token) = held {
        assert_eq!(
            state,
            AuthState::SignedIn,
            "a relay token only while signed in"
        );
        let claims = claims(token.expose()).expect("signed by the issuer");
        assert_eq!(
            (claims["aud"].as_str(), claims["sub"].as_str()),
            (Some(RELAY), Some("person-1"))
        );
    }
    let refreshing = (world.network.iter())
        .filter(|(_, request)| {
            request
                .form
                .as_deref()
                .is_some_and(|form| form.contains("refresh_token="))
        })
        .count();
    assert!(refreshing <= 1, "{refreshing} refreshes in flight");
}
