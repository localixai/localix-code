//! What `localixd remote` says: each state of the switch and the link in words with what to do;
//! and `remote on` through a `serve`, which says one true line once the link it asked for has had
//! its first outcome (reached, or refused once a dial was made), told by `auth/changed`, and
//! "connecting" when the link's first dial has had its time and none came: never a failure that
//! did not happen.

use futures::{SinkExt as _, StreamExt as _};
use serde_json::{Value, json};

use crate::account_command::way::Way;

use super::*;

fn with(state: AuthState, remote: Option<RemoteState>, link: LinkState) -> AuthSnapshot {
    AuthSnapshot {
        state: Open::Known(state),
        remote: remote.map(Open::Known),
        link: Some(Open::Known(link)),
        ..AuthSnapshot::signed_out()
    }
}

#[test]
fn each_state_of_the_switch_and_the_link_is_said_with_what_to_do() {
    let off = with(
        AuthState::SignedIn,
        Some(RemoteState::Off),
        LinkState::Offline,
    );
    assert_eq!(standing(&off), TURN_ON);
    let up = with(
        AuthState::SignedIn,
        Some(RemoteState::On),
        LinkState::Connected,
    );
    assert!(standing(&up).contains("reach this computer"));
    let down = with(
        AuthState::SignedIn,
        Some(RemoteState::On),
        LinkState::Offline,
    );
    assert!(standing(&down).contains("link --status"));
    let older_relay = with(
        AuthState::SignedIn,
        Some(RemoteState::On),
        LinkState::AccountUnsupported,
    );
    assert!(standing(&older_relay).contains("by account yet"));
    let out = with(
        AuthState::SignedOut,
        Some(RemoteState::On),
        LinkState::Offline,
    );
    assert!(standing(&out).contains("localixd login"));
    let no_relay = with(AuthState::SignedIn, None, LinkState::Offline);
    assert!(standing(&no_relay).contains("relay"));
}

fn status(link: &str) -> Value {
    json!({ "state": "signedIn", "remote": "on", "link": link })
}

fn changed(link: &str) -> String {
    json!({ "jsonrpc": "2.0", "method": "_ai.localix/auth/changed", "params": status(link) })
        .to_string()
}

/// A way to a `serve` that writes `lines`, in order, then holds the socket open.
fn serving(lines: Vec<String>) -> Way {
    let said = futures::stream::iter(lines.into_iter().map(Ok));
    let stream = Box::pin(said.chain(futures::stream::pending()));
    let sink = Box::pin(futures::sink::drain().sink_map_err(|never| match never {}));
    Way::Serve {
        sink,
        stream,
        next: 1,
        held: std::collections::VecDeque::new(),
    }
}

/// "the command reports before the link it just asked for has had its chance": the status
/// right after the switch says offline (the link not dialled yet); the line waits for the link's
/// first outcome, here connected.
#[tokio::test(start_paused = true)]
async fn on_says_reached_once_the_link_it_asked_for_is_up() {
    let start = with(
        AuthState::SignedIn,
        Some(RemoteState::On),
        LinkState::Offline,
    );
    let mut way = serving(vec![changed("connecting"), changed("connected")]);
    let line = turned_on(&mut way, start).await;
    assert!(line.contains("reach this computer"), "{line}");
}

/// No outcome within the link's first dial: the honest in-between, never "not reached".
#[tokio::test(start_paused = true)]
async fn on_says_connecting_when_the_first_dial_has_not_ended() {
    let start = with(
        AuthState::SignedIn,
        Some(RemoteState::On),
        LinkState::Offline,
    );
    let mut way = serving(vec![changed("connecting")]);
    let line = turned_on(&mut way, start).await;
    assert_eq!(line, CONNECTING);
}

/// Offline after a dial was made is an outcome that happened (the token refused): said as such.
#[tokio::test(start_paused = true)]
async fn on_says_not_reached_once_a_dial_was_refused() {
    let start = with(
        AuthState::SignedIn,
        Some(RemoteState::On),
        LinkState::Connecting,
    );
    let mut way = serving(vec![changed("offline")]);
    let line = turned_on(&mut way, start).await;
    assert!(line.contains("not reached"), "{line}");
}

/// Nothing to wait for (signed out, or the relay off): said at once.
#[tokio::test(start_paused = true)]
async fn on_with_nothing_to_wait_for_is_said_at_once() {
    let out = with(
        AuthState::SignedOut,
        Some(RemoteState::On),
        LinkState::Offline,
    );
    let line = turned_on(&mut serving(vec![]), out).await;
    assert!(line.contains("localixd login"), "{line}");
}
