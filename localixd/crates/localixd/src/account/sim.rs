//! The keeper simulated (AGENTS.md V2): the real keeper task and its loop, on tokio's paused
//! clock, against the fake issuer in process ([`world`]). Each test walks one story of a
//! person's sign-in, the hours it covers passing in no time: a browser sign-in end to end; a
//! sign-in by code whose asks the issuer holds; a cancel; an attempt that expires; a refresh at
//! its due moment and one refused; a sign-out with the issuer down; a daemon restarted mid-attempt
//! and signed in; begins at once; a disk that will not keep the file; the account's profile read
//! at UserInfo ([`profile`]); the relay's token kept while signed in ([`relay`]). The seeds are
//! counted, so a run is the same every time.

mod profile;
mod relay;
mod world;

use std::time::Duration;

use localixd_account::{Account, Seed, Settings, Stored};
use localixd_contracts::ext::account::{
    ATTEMPT_MS, AuthBeginResult, AuthEndedWhy, AuthHow, AuthSnapshot, AuthState, Issuer,
    NeedsLoginReason,
};
use localixd_contracts::wire::Open;
use localixd_core::{AccountAnswer, AccountAsk};
use tokio::time::Instant;

use super::AccountKeeper;
use super::driver::Clock;
use crate::log::Logger;
use world::{Fake, HOLD, ISSUER, WALL_MS, World};

const DEVICE_ASK: &str = "POST /token urn:ietf:params:oauth:grant-type:device_code";
const REFRESH_ASK: &str = "POST /token refresh_token";

/// A keeper from `loaded`, its seeds counted from `seeds`, its wall clock the world's now.
async fn keeper(world: &World, loaded: Option<Stored>, seeds: u64) -> AccountKeeper {
    keeper_for(world, loaded, seeds, None).await
}

/// [`keeper`], keeping a token for `relay` too.
async fn keeper_for(
    world: &World,
    loaded: Option<Stored>,
    seeds: u64,
    relay: Option<&str>,
) -> AccountKeeper {
    let passed = world.state.lock().await.started().elapsed();
    let clock = Clock::at(WALL_MS + u64::try_from(passed.as_millis()).unwrap());
    let settings = Settings {
        issuer: Issuer::try_from(ISSUER.to_owned()).unwrap(),
        wall_ms: clock.wall_ms(),
        relay: relay.map(str::to_owned),
        // Each keeper a run of its own, as each start of the daemon is.
        run: Seed([u8::try_from(seeds % 251).unwrap(); 32]),
    };
    let account = Account::new(settings, Ok(loaded), clock.now());
    let wire = Fake(world.clone(), seeds);
    AccountKeeper::run(account, wire, clock, Logger::from_env(None))
}

async fn begin(keeper: &AccountKeeper, how: AuthHow) -> AuthBeginResult {
    let answer = keeper.ask(AccountAsk::Begin(how)).await;
    let AccountAnswer::Begun(begun) = answer else {
        panic!("not begun: {answer:?}");
    };
    *begun
}

/// Waits, on the paused clock, until the sign-in stands as `what` says.
async fn until(keeper: &AccountKeeper, what: impl FnMut(&AuthSnapshot) -> bool) -> AuthSnapshot {
    let mut changes = keeper.changes();
    let seen = tokio::time::timeout(Duration::from_hours(1), changes.wait_for(what));
    seen.await
        .expect("in time")
        .expect("the keeper runs")
        .clone()
}

fn is(state: AuthState) -> impl FnMut(&AuthSnapshot) -> bool {
    move |snapshot| snapshot.state == Open::Known(state)
}

/// Signs in with the browser, end to end.
async fn sign_in(world: &World, keeper: &AccountKeeper) -> AuthSnapshot {
    let begun = begin(keeper, AuthHow::Browser).await;
    let page = world.browse(&begun.url).await.expect("the port listens");
    assert_eq!(page.status, 200, "{}", page.text);
    until(keeper, is(AuthState::SignedIn)).await
}

async fn saved(world: &World) -> Vec<Option<Stored>> {
    world.state.lock().await.saved.clone()
}

async fn count(world: &World, ask: &str) -> usize {
    world
        .asked()
        .await
        .iter()
        .filter(|each| *each == ask)
        .count()
}

/// "a browser sign-in: the authorize address on the issuer, the loopback page, the account
/// kept with its refresh token, the port closed"
#[tokio::test(start_paused = true)]
async fn a_browser_signs_in_end_to_end() {
    let world = World::new();
    let keeper = keeper(&world, None, 0).await;
    let begun = begin(&keeper, AuthHow::Browser).await;
    assert!(
        begun.url.starts_with("https://account.test/authorize?"),
        "{}",
        begun.url
    );
    assert_eq!(begun.user_code, None);
    let waiting = keeper.changes().borrow().clone();
    assert_eq!(waiting.state, Open::Known(AuthState::SigningIn));
    assert_eq!(
        waiting.attempt.map(|attempt| attempt.attempt_id),
        Some(begun.attempt_id)
    );
    assert_eq!(world.open_ports().await, 1);
    let page = world.browse(&begun.url).await.unwrap();
    assert_eq!(page.status, 200);
    let signed = until(&keeper, is(AuthState::SignedIn)).await;
    let account = signed.account.unwrap();
    assert_eq!(
        account.email.as_deref(),
        Some(localixd_conformance::issuer::EMAIL)
    );
    assert_eq!((signed.problem, signed.attempt), (None, None));
    let kept = saved(&world).await.pop().flatten().unwrap();
    assert!(kept.refresh_token.is_some());
    assert_eq!(world.open_ports().await, 0);
    let asked = world.asked().await;
    for ask in [
        "GET /.well-known/openid-configuration",
        "POST /token authorization_code",
        "GET /jwks",
        "GET /userinfo",
    ] {
        assert!(asked.iter().any(|each| each == ask), "{ask}: {asked:?}");
    }
}

/// "a sign-in by code: each pending ask held 30 s, the next sent at once, the approval
/// answered at once; never a loop of asks"
#[tokio::test(start_paused = true)]
async fn a_code_sign_in_rides_the_held_answers() {
    let world = World::new();
    let keeper = keeper(&world, None, 0).await;
    let begun = begin(&keeper, AuthHow::Code).await;
    let code = begun.user_code.clone().unwrap();
    assert!(begun.url.starts_with(ISSUER), "{}", begun.url);
    tokio::time::sleep(HOLD * 3 + Duration::from_secs(5)).await;
    // Asks sent at 0, 30, 60 and 90 s; each held one is two answers of the fake's.
    assert_eq!(
        count(&world, DEVICE_ASK).await,
        7,
        "{:?}",
        world.asked().await
    );
    let approved = Instant::now();
    world.approve(&code).await;
    let signed = until(&keeper, is(AuthState::SignedIn)).await;
    assert!(approved.elapsed() < Duration::from_secs(1));
    assert_eq!(signed.account.unwrap().subject, "person-1");
}

/// "a cancel ends the attempt, closes its port, and a second cancel names no attempt"
#[tokio::test(start_paused = true)]
async fn a_cancel_ends_the_attempt_and_closes_its_port() {
    let world = World::new();
    let keeper = keeper(&world, None, 0).await;
    let begun = begin(&keeper, AuthHow::Browser).await;
    let cancel = AccountAsk::Cancel(begun.attempt_id.clone());
    assert!(matches!(
        keeper.ask(cancel.clone()).await,
        AccountAnswer::Cancelled
    ));
    let ended = until(&keeper, |now| now.ended.is_some()).await;
    assert_eq!(ended.state, Open::Known(AuthState::SignedOut));
    assert_eq!(
        ended.ended.unwrap().why,
        Open::Known(AuthEndedWhy::Cancelled)
    );
    assert_eq!(world.open_ports().await, 0);
    assert_eq!(world.browse(&begun.url).await, None);
    assert!(matches!(
        keeper.ask(cancel).await,
        AccountAnswer::UnknownAttempt
    ));
}

/// "an attempt nobody finishes ends `expired` after ten minutes, and nothing is asked after"
#[tokio::test(start_paused = true)]
async fn an_unfinished_attempt_expires_and_asks_no_more() {
    let world = World::new();
    let keeper = keeper(&world, None, 0).await;
    begin(&keeper, AuthHow::Code).await;
    let ended = until(&keeper, |now| now.ended.is_some()).await;
    assert_eq!(ended.ended.unwrap().why, Open::Known(AuthEndedWhy::Expired));
    let asked = world.asked().await.len();
    tokio::time::sleep(Duration::from_millis(ATTEMPT_MS)).await;
    assert_eq!(world.asked().await.len(), asked);
}

/// "the access token is refreshed a minute before it ends, once, and a new refresh token kept"
#[tokio::test(start_paused = true)]
async fn the_token_is_refreshed_at_its_due_moment() {
    let world = World::new();
    let keeper = keeper(&world, None, 0).await;
    sign_in(&world, &keeper).await;
    let first = saved(&world)
        .await
        .pop()
        .flatten()
        .unwrap()
        .refresh_token
        .clone();
    tokio::time::sleep(Duration::from_secs(3_600 - 60 - 5)).await;
    assert_eq!(count(&world, REFRESH_ASK).await, 0);
    tokio::time::sleep(Duration::from_secs(10)).await;
    assert_eq!(count(&world, REFRESH_ASK).await, 1);
    let still = keeper.changes().borrow().clone();
    assert_eq!(still.state, Open::Known(AuthState::SignedIn));
    let rotated = saved(&world)
        .await
        .pop()
        .flatten()
        .unwrap()
        .refresh_token
        .clone();
    assert_ne!(rotated, first);
}

/// "a refresh the issuer refuses asks the person to sign in again, the account named, the
/// token forgotten"
#[tokio::test(start_paused = true)]
async fn a_refused_refresh_needs_a_login() {
    let world = World::new();
    let keeper = keeper(&world, None, 0).await;
    sign_in(&world, &keeper).await;
    world.state.lock().await.issuer.refuse_refresh();
    let needs = until(&keeper, is(AuthState::NeedsLogin)).await;
    assert_eq!(
        needs.reason,
        Some(Open::Known(NeedsLoginReason::RefreshRefused))
    );
    assert!(needs.account.is_some());
    let kept = saved(&world).await.pop().flatten().unwrap();
    assert_eq!(kept.refresh_token, None);
}

/// "a sign-out with the issuer down forgets the sign-in here all the same, and says so"
#[tokio::test(start_paused = true)]
async fn a_sign_out_with_the_issuer_down_still_signs_out() {
    let world = World::new();
    let keeper = keeper(&world, None, 0).await;
    sign_in(&world, &keeper).await;
    world.state.lock().await.issuer.go_down();
    let AccountAnswer::SignedOut(done) = keeper.ask(AccountAsk::SignOut).await else {
        panic!("not signed out");
    };
    assert!(!done.revoked);
    assert!(done.message.is_some());
    let out = keeper.changes().borrow().clone();
    assert_eq!(out, AuthSnapshot::signed_out());
    assert_eq!(saved(&world).await.pop(), Some(None));
}

/// "a sign-out the issuer hears revokes the refresh token there"
#[tokio::test(start_paused = true)]
async fn a_sign_out_revokes_the_token_at_the_issuer() {
    let world = World::new();
    let keeper = keeper(&world, None, 0).await;
    sign_in(&world, &keeper).await;
    let AccountAnswer::SignedOut(done) = keeper.ask(AccountAsk::SignOut).await else {
        panic!("not signed out");
    };
    assert!(done.revoked, "{:?}", done.message);
    assert_eq!(world.state.lock().await.issuer.live_refresh_tokens(), 0);
}

/// "a daemon restarted mid-attempt starts signed out, the old port closed; one restarted
/// signed in refreshes at once"
#[tokio::test(start_paused = true)]
async fn a_restart_drops_the_attempt_and_keeps_the_sign_in() {
    let world = World::new();
    let first = keeper(&world, None, 0).await;
    let begun = begin(&first, AuthHow::Browser).await;
    drop(first);
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert_eq!(world.open_ports().await, 0);
    let second = keeper(&world, None, 100).await;
    assert!(matches!(
        second.ask(AccountAsk::Status).await,
        AccountAnswer::Status(snapshot) if *snapshot == AuthSnapshot::signed_out()
    ));
    assert_eq!(world.browse(&begun.url).await, None);
    sign_in(&world, &second).await;
    drop(second);
    let kept = saved(&world).await.pop().flatten();
    let third = keeper(&world, kept, 200).await;
    let refreshes = count(&world, REFRESH_ASK).await;
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert_eq!(count(&world, REFRESH_ASK).await, refreshes + 1);
    let signed = third.changes().borrow().clone();
    assert_eq!(signed.state, Open::Known(AuthState::SignedIn));
}

/// "begins at once share one attempt; a begin of the other kind replaces it; a begin while
/// signed in is refused"
#[tokio::test(start_paused = true)]
async fn begins_at_once_share_one_attempt() {
    let world = World::new();
    let keeper = keeper(&world, None, 0).await;
    let (one, two) = tokio::join!(
        begin(&keeper, AuthHow::Browser),
        begin(&keeper, AuthHow::Browser)
    );
    assert_eq!(one.attempt_id, two.attempt_id);
    assert_eq!(world.open_ports().await, 1);
    let code = begin(&keeper, AuthHow::Code).await;
    assert_ne!(code.attempt_id, one.attempt_id);
    assert_eq!(world.open_ports().await, 0);
    world.approve(code.user_code.as_deref().unwrap()).await;
    until(&keeper, is(AuthState::SignedIn)).await;
    let again = keeper.ask(AccountAsk::Begin(AuthHow::Browser)).await;
    assert!(matches!(again, AccountAnswer::SignedIn));
}

/// "a sign-in the disk will not keep is signed in for this run, the problem shown"
#[tokio::test(start_paused = true)]
async fn a_failed_write_shows_in_the_status() {
    let world = World::new();
    world.state.lock().await.disk_full = true;
    let keeper = keeper(&world, None, 0).await;
    sign_in(&world, &keeper).await;
    let shown = until(&keeper, |now| now.problem.is_some()).await;
    assert_eq!(shown.state, Open::Known(AuthState::SignedIn));
    assert!(shown.problem.unwrap().contains("no space left"));
}
