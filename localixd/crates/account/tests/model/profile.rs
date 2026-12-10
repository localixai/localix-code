//! The account's profile in the sign-in machine: UserInfo read after a sign-in and after each
//! refresh, its `sub` held to the ID token's, and a profile that cannot be read never undoing a
//! sign-in.

use std::time::Duration;

use localixd_conformance::issuer::{EMAIL, NAME, Profile};
use localixd_contracts::ext::account::{AuthEndedWhy, AuthHow, AuthState};
use localixd_contracts::wire::Open;

use super::state;
use super::world::World;

/// A code sign-in run to its end against `world`'s issuer.
fn code_sign_in(world: &mut World) {
    world.begin(AuthHow::Code);
    world.pump();
    let code = world.account.snapshot().attempt.unwrap().user_code.unwrap();
    world.issuer.approve(&code);
    world.wait(Duration::from_secs(5));
}

#[test]
fn a_profile_of_another_account_fails_the_sign_in() {
    let mut world = World::new(Ok(None));
    world.issuer.profile(Profile::Other);
    code_sign_in(&mut world);
    assert_eq!(state(&world), AuthState::SignedOut);
    let ended = world.account.snapshot().ended.unwrap();
    assert_eq!(ended.why, Open::Known(AuthEndedWhy::Failed));
    assert!(ended.message.unwrap().contains("another account"));
    assert_eq!(world.saved, None, "nothing kept");
}

#[test]
fn a_profile_that_cannot_be_read_keeps_the_sign_in_and_the_next_refresh_reads_it() {
    let mut world = World::new(Ok(None));
    world.issuer.profile(Profile::Down);
    code_sign_in(&mut world);
    assert_eq!(state(&world), AuthState::SignedIn);
    let snapshot = world.account.snapshot();
    assert_eq!(snapshot.account.unwrap().email, None);
    let problem = snapshot.problem.unwrap();
    assert!(
        problem.contains("profile could not be read") && problem.contains("503"),
        "{problem}"
    );
    world.issuer.profile(Profile::Given);
    world.wait(Duration::from_secs(3600));
    let snapshot = world.account.snapshot();
    assert_eq!(snapshot.problem, None);
    assert_eq!(snapshot.account.unwrap().name.as_deref(), Some(NAME));
    let kept = world.saved.clone().flatten().unwrap();
    assert_eq!(
        (kept.email.as_deref(), kept.email_verified),
        (Some(EMAIL), Some(true))
    );
    // A profile of another account after a refresh changes nothing but says so.
    world.issuer.profile(Profile::Other);
    world.wait(Duration::from_secs(3600));
    assert_eq!(state(&world), AuthState::SignedIn);
    let snapshot = world.account.snapshot();
    assert!(snapshot.problem.unwrap().contains("another account"));
    assert_eq!(snapshot.account.unwrap().subject, "person-1");
}

#[test]
fn the_id_tokens_claims_are_kept_when_the_profile_cannot_be_read() {
    let mut world = World::new(Ok(None));
    world.issuer.claims_in_id_token();
    world.issuer.profile(Profile::Down);
    code_sign_in(&mut world);
    let account = world.account.snapshot().account.unwrap();
    assert_eq!(
        (account.email.as_deref(), account.email_verified),
        (Some(EMAIL), Some(true))
    );
}
