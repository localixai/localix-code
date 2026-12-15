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
    let live = world.issuer.live_refresh_tokens();
    world.wait(Duration::ZERO);
    let token = world.account.relay_token().expect("held").clone();
    let claims = claims(token.expose()).unwrap();
    assert_eq!(claims["aud"], RELAY);
    assert_eq!(claims["sub"], "person-1");
    assert_eq!(claims["client_id"], "localixd");
    assert_eq!(world.relay, [Some(token)], "told once");
    assert_eq!(
        world.issuer.live_refresh_tokens(),
        live,
        "the refresh token stays"
    );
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
