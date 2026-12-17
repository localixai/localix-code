//! The relay's token as the keeper keeps it (`docs/account.md`, "The relay's token"): asked by
//! a refresh for the relay as soon as the person is signed in, told on the keeper's watch, asked
//! again before it ends, and gone at the sign-out, so the link follows each with no restart.

use std::time::Duration;

use localixd_core::{AccountAnswer, AccountAsk};

use super::world::World;
use super::{keeper_for, sign_in};

const RELAY: &str = "https://relay.example";
const RELAY_ASK: &str = "POST /token refresh_token for https://relay.example";

/// The relay's token's claims, as the fake issuer signed them.
fn claims(token: &localixd_account::secrets::Secret) -> serde_json::Value {
    localixd_conformance::issuer::claims(token.expose()).expect("the issuer's token")
}

#[tokio::test(start_paused = true)]
async fn the_relays_token_is_kept_while_signed_in_and_gone_at_the_sign_out() {
    let world = World::new();
    let keeper = keeper_for(&world, None, 0, Some(RELAY)).await;
    let mut relay = keeper.relay_token();
    assert!(
        relay.borrow_and_update().is_none(),
        "no token before the sign-in"
    );
    sign_in(&world, &keeper).await;
    relay.changed().await.unwrap();
    let first = relay
        .borrow_and_update()
        .clone()
        .expect("a token once signed in");
    let said = claims(&first);
    assert_eq!(said["aud"], RELAY);
    assert_eq!(said["client_id"], "localixd");
    assert_eq!(
        world
            .asked()
            .await
            .iter()
            .filter(|ask| *ask == RELAY_ASK)
            .count(),
        1
    );
    // An hour on, it was asked again before it ended, and told.
    tokio::time::sleep(Duration::from_secs(3_600)).await;
    let again = relay.borrow_and_update().clone().expect("still a token");
    assert_ne!(again, first, "a fresh token is told");
    let AccountAnswer::SignedOut(_) = keeper.ask(AccountAsk::SignOut).await else {
        panic!("not signed out");
    };
    relay.changed().await.unwrap();
    assert!(
        relay.borrow().is_none(),
        "the sign-out takes the token away"
    );
}

/// "a token the relay refused is renewed at once, never sent again" (`docs/link.md`, "The
/// token"): the link's 401 reaches the keeper, which tells a fresh token on its watch.
#[tokio::test(start_paused = true)]
async fn a_token_the_relay_refused_is_renewed_at_once() {
    let world = World::new();
    let keeper = keeper_for(&world, None, 0, Some(RELAY)).await;
    let mut relay = keeper.relay_token();
    sign_in(&world, &keeper).await;
    relay.changed().await.unwrap();
    let refused = relay.borrow_and_update().clone().expect("a token");
    tokio::time::sleep(Duration::from_secs(1)).await;
    keeper.renewer().refused(refused.expose());
    relay.changed().await.unwrap();
    let fresh = relay.borrow_and_update().clone().expect("a fresh token");
    assert_ne!(fresh, refused);
    let asks = world.asked().await;
    assert_eq!(asks.iter().filter(|ask| *ask == RELAY_ASK).count(), 2);
}

/// "a sign-in another process kept is taken up when account.json changes"
#[tokio::test(start_paused = true)]
async fn a_sign_in_kept_by_another_process_is_taken_up() {
    use localixd_contracts::ext::account::AuthState;
    let world = World::new();
    let other = keeper_for(&world, None, 0, Some(RELAY)).await;
    sign_in(&world, &other).await;
    drop(other);
    // A `serve` started before the file was written: it began signed out.
    let serve = keeper_for(&world, None, 7, Some(RELAY)).await;
    let mut relay = serve.relay_token();
    serve.kept_changed();
    super::until(&serve, super::is(AuthState::SignedIn)).await;
    relay.changed().await.unwrap();
    assert!(relay.borrow().is_some(), "the link gets its token");
}
