//! The two renewals of a sign-in, the account's own token and the relay's, when they fail: each
//! waits by its own failures (5 s, doubling to 300 s), one is in flight at a time, and what they
//! end in differs only where it must (the profile follows the account's own alone).

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

#[path = "model/world.rs"]
#[expect(dead_code, reason = "each test file uses part of the world")]
mod world;

use std::time::Duration;

use localixd_account::Input;
use localixd_contracts::ext::account::{AuthHow, AuthState};
use localixd_contracts::wire::Open;
use world::{RELAY, World};

/// A world signed in by the browser, holding the account's token and the relay's.
fn signed_in() -> World {
    let mut world = World::with(world::settings(), Ok(None));
    world.begin(AuthHow::Browser);
    world.pump();
    world.browser(1).unwrap();
    world.pump();
    world.wait(Duration::ZERO);
    world
}

fn relay_asks(world: &World) -> usize {
    let wanted = format!("POST /token refresh_token for {RELAY}");
    let asked = world.issuer.asked().iter();
    asked.filter(|asked| **asked == wanted).count()
}

/// Every request in flight answered by a network that is gone: what was asked, in order.
fn lost(world: &mut World) -> Vec<String> {
    let mut asked = Vec::new();
    while let Some((id, request)) = world.network.pop_front() {
        let form = request.form.unwrap_or_default();
        let relay = form.contains("&resource=");
        let what = request.url.rsplit('/').next().unwrap_or_default();
        asked.push(format!(
            "{what}{}",
            if relay { " for the relay" } else { "" }
        ));
        let answer = Err("connection refused".to_owned());
        world.feed(Input::Http { id, answer });
    }
    asked
}

/// The next due moment come and asked with the network gone: how long the machine waited for it,
/// and what it asked.
fn next_lost(world: &mut World) -> (u64, Vec<String>) {
    let due = world.account.next_due().expect("a retry is armed");
    let waited = due.as_millis().saturating_sub(world.now.as_millis());
    world.now = due.max(world.now);
    world.feed(Input::Due);
    (waited / 1000, lost(world))
}

/// "retried after 5 s, doubling to 300 s", each of the two for itself: the relay's failures do
/// not lengthen the account's own wait, nor put it off, and both come back once the network does.
#[test]
fn with_the_network_gone_each_renewal_waits_by_its_own_failures() {
    let mut world = signed_in();
    let held = world.account.relay_token().expect("held").clone();
    let own = world.account.access_token().expect("held").clone();
    let begun = world.now.as_millis();
    world.feed(Input::RelayRefused(held.clone()));
    let mut waits = Vec::new();
    let first = loop {
        let (waited, asked) = next_lost(&mut world);
        assert_eq!(asked.len(), 1, "one in flight at a time: {asked:?}");
        if asked == ["token"] {
            break world.now.as_millis() - begun;
        }
        assert_eq!(asked, ["token for the relay"]);
        waits.push(waited);
    };
    assert_eq!(waits[..8], [0, 5, 10, 20, 40, 80, 160, 300]);
    assert!(waits[8..].iter().all(|wait| *wait == 300), "{waits:?}");
    assert_eq!(first, 3_540_000, "its own moment, 60 s before its end");
    // Its own first failure waits 5 s, however often the relay's failed.
    assert_eq!(next_lost(&mut world), (5, vec!["token".to_owned()]));
    assert_eq!(world.account.relay_token(), Some(&held), "kept meanwhile");
    assert_eq!(world.account.access_token(), Some(&own), "kept meanwhile");
    assert_eq!(
        world.account.snapshot().state,
        Open::Known(AuthState::SignedIn)
    );
    world.wait(Duration::from_mins(5));
    assert_ne!(world.account.relay_token(), Some(&held));
    assert_ne!(world.account.access_token(), Some(&own));
    // A renewal that went through starts the count again.
    let renewed = world.account.relay_token().expect("held").clone();
    world.feed(Input::RelayRefused(renewed));
    assert_eq!(next_lost(&mut world).0, 0);
    assert_eq!(next_lost(&mut world).0, 5);
}

/// A daemon started with no network has no address to ask yet: each renewal reads the issuer's
/// document first, its own before the relay's, and each fails and waits by itself.
#[test]
fn started_with_no_network_each_renewal_reads_the_document_and_waits() {
    let world = signed_in();
    let mut world = World::new(Ok(world.saved.unwrap()));
    let document = vec!["openid-configuration".to_owned()];
    assert_eq!(next_lost(&mut world), (0, document.clone()), "its own");
    assert_eq!(world.account.next_due(), Some(world.now), "the relay's");
    assert_eq!(next_lost(&mut world), (0, document.clone()));
    assert_eq!(next_lost(&mut world), (5, document));
    assert_eq!(world.account.relay_token(), None);
    assert_eq!(
        world.account.snapshot().state,
        Open::Known(AuthState::SignedIn)
    );
}

/// The account's own renewal is followed by its profile, the relay's by nothing; a proof the
/// issuer refuses at the account's own is said until one goes through.
#[test]
fn the_accounts_own_renewal_says_a_refused_proof_and_alone_reads_the_profile() {
    let mut world = signed_in();
    let profiles = |world: &World| {
        let asked = world.issuer.asked().iter();
        asked.filter(|asked| asked.contains("userinfo")).count()
    };
    assert_eq!(profiles(&world), 1, "the sign-in's alone");
    // The relay's token is renewed first, so the account's own is the next due.
    world.wait(Duration::from_mins(1));
    let held = world.account.relay_token().expect("held").clone();
    world.feed(Input::RelayRefused(held));
    world.wait(Duration::ZERO);
    assert_eq!(profiles(&world), 1);
    let relays = relay_asks(&world);
    world.issuer_skew_ms = 300_000;
    world.wait(Duration::from_mins(58));
    let problem = world.account.snapshot().problem.expect("said");
    assert!(
        problem.contains("proof of this computer's key"),
        "{problem}"
    );
    world.issuer_skew_ms = 0;
    world.wait(Duration::from_secs(5));
    assert_eq!(world.account.snapshot().problem, None);
    assert_eq!(profiles(&world), 2, "read again with the new token");
    assert_eq!(relay_asks(&world), relays, "the relay's was not due");
}
