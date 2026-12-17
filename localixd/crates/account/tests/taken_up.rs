//! A sign-in another process kept (`docs/account.md`, "One sign-in a machine"): `localixd login`
//! that found no `serve` signs in with a keeper of its own and writes `account.json`; a `serve`
//! that started meanwhile hears the file change and takes the sign-in up, refreshing at once. A
//! keeper signed in already, or one whose file holds no grant, changes nothing.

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
use world::World;

/// The `account.json` a sign-in by the browser left.
fn kept_by_another() -> (World, localixd_account::Stored) {
    let mut world = World::new(Ok(None));
    world.begin(AuthHow::Browser);
    world.pump();
    world.browser(1).unwrap();
    world.pump();
    world.wait(Duration::ZERO);
    let saved = world.saved.clone().unwrap().expect("a grant kept");
    (world, saved)
}

#[test]
fn a_sign_in_kept_by_another_process_is_taken_up_and_refreshed() {
    let (other, kept) = kept_by_another();
    let mut world = World::new(Ok(None));
    world.issuer = other.issuer;
    assert_eq!(
        world.account.snapshot().state,
        Open::Known(AuthState::SignedOut)
    );
    world.feed(Input::Kept(Ok(Some(kept))));
    let snapshot = world.account.snapshot();
    assert_eq!(snapshot.state, Open::Known(AuthState::SignedIn));
    assert_eq!(world.told.last(), Some(&snapshot), "told once");
    assert_eq!(
        world.account.next_due(),
        Some(world.now),
        "refreshed at once"
    );
}

#[test]
fn a_keeper_signed_in_or_a_file_with_no_grant_changes_nothing() {
    let (mut world, kept) = kept_by_another();
    let before = world.account.snapshot();
    let told = world.told.len();
    world.feed(Input::Kept(Ok(Some(kept))));
    assert_eq!(world.account.snapshot(), before);
    assert_eq!(world.told.len(), told);
    let mut out = World::new(Ok(None));
    out.feed(Input::Kept(Ok(None)));
    out.feed(Input::Kept(Err("account.json: unreadable".to_owned())));
    assert_eq!(
        out.account.snapshot().state,
        Open::Known(AuthState::SignedOut)
    );
}
