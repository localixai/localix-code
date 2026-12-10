//! The account's profile in the simulation (V2): read at the fake issuer's UserInfo endpoint
//! after the sign-in and after each refresh, since its ID token names only `sub`; a profile of
//! another account fails the sign-in; one that cannot be read keeps the sign-in, says so, and
//! is read at the next refresh.

use localixd_conformance::issuer::{EMAIL, NAME, Profile};
use localixd_contracts::ext::account::{AuthEndedWhy, AuthHow, AuthState};
use localixd_contracts::wire::Open;

use super::world::World;
use super::{begin, count, keeper, saved, sign_in, until};

const USERINFO: &str = "GET /userinfo";

/// "the email and the name, which the ID token leaves out, read at UserInfo and kept"
#[tokio::test(start_paused = true)]
async fn the_profile_is_read_at_userinfo_and_kept() {
    let world = World::new();
    let keeper = keeper(&world, None, 0).await;
    let signed = sign_in(&world, &keeper).await;
    let account = signed.account.unwrap();
    assert_eq!(account.email.as_deref(), Some(EMAIL));
    assert_eq!(
        (account.name.as_deref(), account.email_verified),
        (Some(NAME), Some(true))
    );
    let kept = saved(&world).await.pop().flatten().unwrap();
    assert_eq!(kept.account(), account);
    assert_eq!(count(&world, USERINFO).await, 1);
}

/// "a profile of another account than the ID token's fails the sign-in; nothing is kept"
#[tokio::test(start_paused = true)]
async fn a_profile_of_another_account_fails_the_sign_in() {
    let world = World::new();
    world.state.lock().await.issuer.profile(Profile::Other);
    let keeper = keeper(&world, None, 0).await;
    let begun = begin(&keeper, AuthHow::Code).await;
    world.approve(begun.user_code.as_deref().unwrap()).await;
    let ended = until(&keeper, |snapshot| snapshot.ended.is_some()).await;
    assert_eq!(ended.state, Open::Known(AuthState::SignedOut));
    let ended = ended.ended.unwrap();
    assert_eq!(ended.why, Open::Known(AuthEndedWhy::Failed));
    assert!(ended.message.unwrap().contains("another account"));
    assert!(saved(&world).await.is_empty(), "nothing kept");
}

/// "UserInfo down: signed in all the same with what is known, the status says why, and the
/// refresh an hour later reads the profile"
#[tokio::test(start_paused = true)]
async fn a_profile_that_cannot_be_read_keeps_the_sign_in() {
    let world = World::new();
    world.state.lock().await.issuer.profile(Profile::Down);
    let keeper = keeper(&world, None, 0).await;
    let signed = sign_in(&world, &keeper).await;
    assert_eq!(signed.account.unwrap().email, None);
    let problem = signed.problem.unwrap();
    assert!(problem.contains("profile could not be read"), "{problem}");
    world.state.lock().await.issuer.profile(Profile::Given);
    let read = until(&keeper, |snapshot| snapshot.problem.is_none()).await;
    assert_eq!(read.state, Open::Known(AuthState::SignedIn));
    assert_eq!(read.account.unwrap().email.as_deref(), Some(EMAIL));
    let kept = saved(&world).await.pop().flatten().unwrap();
    assert_eq!(kept.email.as_deref(), Some(EMAIL));
    assert_eq!(
        count(&world, USERINFO).await,
        2,
        "once at the sign-in, once after the refresh"
    );
}
