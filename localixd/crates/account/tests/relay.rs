//! The relay's token against the fake issuer (`docs/link.md`, "Admission"): asked by a refresh
//! that names the relay as its `resource` right after a sign-in, for the relay alone; one refresh
//! in flight at a time; renewed 60 s before it ends; retried when the issuer fails; dropped at a
//! sign-out and when a login is needed; never asked with no relay set.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

#[path = "model/world.rs"]
mod world;

use std::time::Duration;

use localixd_account::{Answer, Input, Settings};
use localixd_conformance::issuer::claims;
use localixd_contracts::ext::account::{AuthHow, AuthState};
use localixd_contracts::wire::Open;
use world::{RELAY, World};

/// A world signed in by the browser, the relay's first refresh not yet due.
fn signed_in(settings: Settings) -> World {
    let mut world = World::with(settings, Ok(None));
    world.begin(AuthHow::Browser);
    world.pump();
    world.browser(1).unwrap();
    world.pump();
    world
}

/// The refresh token `account.json` holds now.
fn saved_token(world: &World) -> String {
    let saved = world.saved.as_ref().and_then(Option::as_ref);
    let token = saved.and_then(|kept| kept.refresh_token.clone());
    token.expect("a sign-in saved with its token")
}

fn relay_asks(world: &World) -> usize {
    let wanted = format!("POST /token refresh_token for {RELAY}");
    (world.issuer.asked().iter())
        .filter(|asked| **asked == wanted)
        .count()
}

#[test]
fn a_sign_in_is_followed_by_the_relays_token_for_the_relay_alone() {
    let mut world = signed_in(world::settings());
    assert_eq!(world.account.relay_token(), None, "not before it is asked");
    assert_eq!(world.account.next_due(), Some(world.now), "asked at once");
    world.wait(Duration::ZERO);
    let token = world.account.relay_token().expect("held").clone();
    let claims = claims(token.expose()).unwrap();
    assert_eq!(claims["aud"], RELAY);
    assert_eq!(claims["sub"], "person-1");
    assert_eq!(claims["client_id"], "localixd");
    assert_eq!(world.relay, [Some(token)], "told once");
}

/// "the issuer rotates the refresh token as on any refresh, and the daemon keeps the new one"
/// (`docs/account.md`): the token the relay's refresh spent is saved no more, the one it was
/// answered is, and the next refresh sends that one.
#[test]
fn the_refresh_token_the_relays_refresh_is_answered_is_saved_and_sent_next() {
    let mut world = signed_in(world::settings());
    let first = saved_token(&world);
    world.wait(Duration::ZERO);
    let rotated = saved_token(&world);
    assert_ne!(rotated, first, "the spent token is still saved");
    assert_eq!(world.issuer.live_refresh_tokens(), 1, "one is live");
    let held = world.account.relay_token().expect("held").clone();
    world.feed(Input::RelayRefused(held));
    world.feed(Input::Due);
    let sent = world.network.front().expect("a renewal").1.form.clone();
    let sent = sent.expect("a form");
    assert!(
        sent.split('&')
            .any(|pair| pair == format!("refresh_token={rotated}")),
        "{sent}"
    );
    world.pump();
    assert_eq!(relay_asks(&world), 2);
    // A daemon started again from what is saved now signs in with it.
    let kept = world.saved.clone().unwrap();
    let issuer = world.issuer;
    let mut again = World::new(Ok(kept));
    again.issuer = issuer;
    again.wait(Duration::ZERO);
    assert_eq!(
        again.account.snapshot().state,
        Open::Known(AuthState::SignedIn)
    );
    assert!(again.account.relay_token().is_some());
}

/// "every access token of one sign-in names its grant (`gid`), and another sign-in's another":
/// what the relay knows a machine by.
#[test]
fn the_relays_token_names_the_grant_of_its_sign_in() {
    let mut world = signed_in(world::settings());
    let gid = |world: &World| {
        let token = world.account.relay_token().expect("held");
        let claims = claims(token.expose()).unwrap();
        claims["gid"].as_str().map(str::to_owned)
    };
    world.wait(Duration::ZERO);
    let first = gid(&world);
    assert!(first.is_some(), "no gid");
    // Past the account's own renewal and the relay's, the grant is the same.
    world.wait(Duration::from_hours(1));
    assert_eq!(gid(&world), first);
    let call = world.call();
    world.feed(Input::SignOut(call));
    world.pump();
    world.begin(AuthHow::Browser);
    world.pump();
    world.browser(2).unwrap();
    world.pump();
    world.wait(Duration::ZERO);
    assert!(gid(&world).is_some());
    assert_ne!(gid(&world), first, "another sign-in is another grant");
}

#[test]
fn a_kept_sign_in_refreshes_its_own_token_first_and_one_at_a_time() {
    let mut world = signed_in(world::settings());
    world.wait(Duration::ZERO);
    let kept = world.saved.clone().unwrap();
    let issuer = world.issuer;
    let mut world = World::new(Ok(kept));
    world.issuer = issuer;
    let before = relay_asks(&world);
    world.feed(Input::Due);
    assert_eq!(world.network.len(), 1, "one request");
    assert_eq!(
        world.account.next_due(),
        None,
        "nothing else while it is in flight"
    );
    world.pump();
    assert_eq!(relay_asks(&world), before, "its own first");
    world.wait(Duration::ZERO);
    assert_eq!(relay_asks(&world), before + 1);
    assert!(world.account.relay_token().is_some());
}

#[test]
fn the_token_is_renewed_before_it_ends_and_retried_when_the_issuer_fails() {
    let mut world = signed_in(world::settings());
    world.wait(Duration::ZERO);
    world.wait(Duration::from_secs(3_539));
    assert_eq!(relay_asks(&world), 1, "not before 60 s from its end");
    world.wait(Duration::from_secs(1));
    assert_eq!(relay_asks(&world), 2);
    assert_eq!(world.relay.len(), 2, "the new token told");
    world.issuer.go_down();
    world.wait(Duration::from_mins(59));
    assert!(
        world.account.relay_token().is_some(),
        "kept while it is retried"
    );
    let due = world.account.next_due().unwrap();
    assert!(
        due <= world.now.after(Duration::from_secs(5)),
        "retried after 5 s"
    );
}

#[test]
fn a_sign_out_and_a_needed_login_drop_it() {
    let mut world = signed_in(world::settings());
    world.wait(Duration::ZERO);
    let call = world.call();
    world.feed(Input::SignOut(call));
    world.pump();
    assert!(matches!(world.last(call), Some(Answer::SignedOut(_))));
    assert_eq!(world.relay.last(), Some(&None));
    assert_eq!(world.account.relay_token(), None);
    let mut world = signed_in(world::settings());
    world.wait(Duration::ZERO);
    world.issuer.refuse_refresh();
    world.wait(Duration::from_mins(59));
    assert_eq!(
        world.account.snapshot().state,
        Open::Known(AuthState::NeedsLogin)
    );
    assert_eq!(world.relay.last(), Some(&None));
}

#[test]
fn with_no_relay_set_no_token_is_asked() {
    let settings = Settings {
        relay: None,
        ..world::settings()
    };
    let mut world = signed_in(settings);
    world.wait(Duration::from_hours(2));
    assert_eq!(world.account.relay_token(), None);
    assert_eq!(world.relay.len(), 0, "{:?}", world.relay);
    let resource = (world.issuer.asked().iter()).any(|asked| asked.contains(" for "));
    assert!(!resource, "{:?}", world.issuer.asked());
}

/// "a token the relay refused is renewed at once, never sent again" (`docs/link.md`, "The
/// token"): the relay's word is enough, whatever the token's own end says (a machine asleep past
/// it, a clock that stood still).
#[test]
fn a_token_the_relay_refused_is_renewed_at_once() {
    let mut world = signed_in(world::settings());
    world.wait(Duration::ZERO);
    let refused = world.account.relay_token().expect("held").clone();
    assert_eq!(relay_asks(&world), 1);
    world.feed(Input::RelayRefused(refused.clone()));
    assert_eq!(world.account.next_due(), Some(world.now), "renewed at once");
    world.wait(Duration::ZERO);
    assert_eq!(relay_asks(&world), 2);
    let fresh = world.account.relay_token().expect("held").clone();
    assert_ne!(fresh, refused, "a fresh token, told");
    assert_eq!(world.relay.last(), Some(&Some(fresh)));
    // A late word about the refused token changes nothing: the fresh one is not asked again.
    world.feed(Input::RelayRefused(refused));
    assert!(world.account.next_due().unwrap() > world.now);
    world.wait(Duration::ZERO);
    assert_eq!(relay_asks(&world), 2);
}

/// "a renewal the issuer refuses ends the sign-in: needs a login, the link with no token"
#[test]
fn a_renewal_the_issuer_refuses_needs_a_login_and_no_token_is_left() {
    let mut world = signed_in(world::settings());
    world.wait(Duration::ZERO);
    let refused = world.account.relay_token().expect("held").clone();
    world.issuer.refuse_refresh();
    world.feed(Input::RelayRefused(refused));
    world.wait(Duration::ZERO);
    let snapshot = world.account.snapshot();
    assert_eq!(snapshot.state, Open::Known(AuthState::NeedsLogin));
    assert!(snapshot.reason.is_some(), "{snapshot:?}");
    assert_eq!(world.account.relay_token(), None);
    assert_eq!(world.relay.last(), Some(&None));
    assert_eq!(world.account.next_due(), None, "nothing retried");
}

#[test]
fn a_relay_token_renews_after_the_computer_sleeps_past_the_dpop_window() {
    let mut world = signed_in(world::settings());
    world.wait(Duration::ZERO);
    let refused = world.account.relay_token().expect("held").clone();
    assert_eq!(relay_asks(&world), 1);
    // OS sleeps 10 minutes: monotonic `Now` pauses while real UTC and the issuer advance 600 s.
    world.sleep_os(Duration::from_mins(10));
    world.feed(Input::RelayRefused(refused.clone()));
    world.wait(Duration::ZERO);
    let fresh = world.account.relay_token().expect("held").clone();
    assert_ne!(fresh, refused, "DPoP proof used post-sleep UTC wall clock");
    assert_eq!(relay_asks(&world), 2);
    assert_eq!(world.account.snapshot().problem, None);
}

#[test]
fn a_browser_sign_in_succeeds_after_the_computer_sleeps() {
    let mut world = World::with(world::settings(), Ok(None));
    world.sleep_os(Duration::from_mins(10));
    world.begin(AuthHow::Browser);
    world.pump();
    world.browser(1).unwrap();
    world.pump();
    let snapshot = world.account.snapshot();
    assert_eq!(snapshot.state, Open::Known(AuthState::SignedIn));
    assert_eq!(snapshot.problem, None);
}

#[test]
fn tokens_refresh_immediately_when_wall_clock_jumps_past_expiry() {
    let mut world = signed_in(world::settings());
    world.wait(Duration::ZERO);
    let first = world.account.relay_token().expect("held").clone();
    // Sleep 2 hours past the 1-hour token lifetime without advancing monotonic `Now`.
    world.sleep_os(Duration::from_hours(2));
    assert_eq!(world.account.next_due(), Some(world.now));
    world.wait(Duration::ZERO);
    let refreshed = world.account.relay_token().expect("held").clone();
    assert_ne!(refreshed, first);
    assert_eq!(relay_asks(&world), 2);
}

#[test]
fn a_refused_relay_dpop_proof_reports_a_problem_and_clears_on_recovery() {
    let mut world = signed_in(world::settings());
    world.wait(Duration::ZERO);
    let held = world.account.relay_token().expect("held").clone();
    // Host clock trails the issuer by 5 minutes: issuer rejects DPoP with `invalid_dpop_proof`.
    world.issuer_skew_ms = 300_000;
    world.feed(Input::RelayRefused(held));
    world.wait(Duration::ZERO);
    let problem = world
        .account
        .snapshot()
        .problem
        .expect("DPoP refusal surfaced on relay refresh");
    assert!(
        problem.contains("proof of this computer's key"),
        "{problem}"
    );
    // Once the host clock is synced back, the next retry succeeds and clears the problem.
    world.issuer_skew_ms = 0;
    world.wait(Duration::from_secs(5));
    assert_eq!(world.account.snapshot().problem, None);
    assert_eq!(relay_asks(&world), 3);
}
