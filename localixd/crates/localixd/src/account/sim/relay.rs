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
