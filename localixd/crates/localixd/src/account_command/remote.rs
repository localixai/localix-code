//! `localixd remote on|off|status` (`docs/link.md`, "Remote access"): through the running
//! `serve` when one answers (`_ai.localix/remote/set`, then where the sign-in and the link
//! stand), else on `remote.json` alone, which the next `serve` (or the one starting, by its
//! folder's watch) follows. `on` says one true line once the link it asked for had its first
//! outcome, heard as `auth/changed`, within the link's own first dial ([`DIAL_TIMEOUT`]), or that
//! it is connecting: never a failure that did not happen. And the one line `login` ends with on a
//! machine that admits by account: whether this machine is reached now, and how to turn that on.

use std::path::Path;

use localixd_contracts::ext::account::{AuthSnapshot, AuthState};
use localixd_contracts::ext::remote::{LinkState, RemoteState};
use localixd_contracts::wire::Open;
use localixd_core::AccountAsk;
use localixd_link::DIAL_TIMEOUT;

use super::way::Way;
use super::{parse, say};

/// A `remote` command.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RemoteCommand {
    /// `remote on`.
    On,
    /// `remote off`.
    Off,
    /// `remote status`.
    Status,
}

/// What `on` says when remote access is off.
pub(super) const TURN_ON: &str =
    "Remote access is off: localixd remote on lets your other devices reach this computer.";

/// What `on` says when the link's first dial had its time and no outcome came.
pub(super) const CONNECTING: &str = "Remote access is on. Connecting…";

/// Runs the command.
pub(super) async fn run(home: &Path, command: RemoteCommand) -> Result<(), String> {
    let turn = match command {
        RemoteCommand::On => Some(true),
        RemoteCommand::Off => Some(false),
        RemoteCommand::Status => None,
    };
    if let Some(mut way) = Way::serve(home).await? {
        if let Some(on) = turn {
            way.call(AccountAsk::Remote(on)).await?;
        }
        let snapshot: AuthSnapshot = parse(way.call(AccountAsk::Status).await?)?;
        let line = if turn == Some(true) {
            turned_on(&mut way, snapshot).await
        } else {
            standing(&snapshot)
        };
        say(&line);
        return Ok(());
    }
    let (folder, on) = (home.to_owned(), turn);
    let kept = tokio::task::spawn_blocking(move || match on {
        Some(on) => crate::remote::save(&folder, on).map(|()| on),
        None => crate::remote::read(&folder),
    })
    .await
    .map_err(|error| error.to_string())??;
    let state = if kept { "on" } else { "off" };
    say(&format!(
        "Remote access is {state} (no localixd serve runs: it follows this when it starts)."
    ));
    Ok(())
}

/// Where remote access and the link stand, in words, for a running `serve`.
pub(super) fn standing(snapshot: &AuthSnapshot) -> String {
    let signed_in = snapshot.state == Open::Known(AuthState::SignedIn);
    match (&snapshot.remote, &snapshot.link) {
        (None, _) => "Remote access needs the relay, which is off ([relay] enabled = false in \
                      daemon.toml)."
            .to_owned(),
        (Some(Open::Known(RemoteState::On)), _) if !signed_in => {
            "Remote access is on; this computer links once it is signed in (localixd login)."
                .to_owned()
        }
        (Some(Open::Known(RemoteState::On)), Some(Open::Known(LinkState::Connected))) => {
            "Remote access is on: your other devices reach this computer.".to_owned()
        }
        (Some(Open::Known(RemoteState::On)), Some(Open::Known(LinkState::AccountUnsupported))) => {
            "Remote access is on, but this relay does not connect devices by account yet: only \
             devices let in before, or by an invite, reach this computer."
                .to_owned()
        }
        (Some(Open::Known(RemoteState::On)), Some(Open::Known(LinkState::Offline))) => {
            "Remote access is on, but the relay is not reached: localixd link --status says why."
                .to_owned()
        }
        (Some(Open::Known(RemoteState::On)), _) => {
            "Remote access is on: connecting to the relay.".to_owned()
        }
        (Some(Open::Known(RemoteState::Off) | Open::Unknown(_)), _) => TURN_ON.to_owned(),
    }
}

/// What `on` says, from the status right after the switch: at once when there is nothing to wait
/// for (signed out, the relay off) or the link is up already; else after the link's first
/// outcome, told by `auth/changed`: up, a relay that does not connect devices by account, or
/// offline once a dial was made (refused). The link's first dial bounds the wait; past it, or
/// with the socket gone, it is connecting.
pub(super) async fn turned_on(way: &mut Way, mut snapshot: AuthSnapshot) -> String {
    let waiting = tokio::time::timeout(DIAL_TIMEOUT, async {
        let mut dialled = false;
        loop {
            if let Some(line) = outcome(&snapshot, &mut dialled) {
                return line;
            }
            match way.changed().await {
                Some(next) => snapshot = next,
                None => return CONNECTING.to_owned(),
            }
        }
    });
    waiting.await.unwrap_or_else(|_late| CONNECTING.to_owned())
}

/// The line `on` may say of `snapshot`, if it is an outcome; `dialled` remembers that a dial was
/// made, so an offline after it is a refusal and an offline before it is not yet anything.
fn outcome(snapshot: &AuthSnapshot, dialled: &mut bool) -> Option<String> {
    let on = snapshot.remote == Some(Open::Known(RemoteState::On));
    if !on || snapshot.state != Open::Known(AuthState::SignedIn) {
        return Some(standing(snapshot));
    }
    match &snapshot.link {
        Some(Open::Known(LinkState::Connecting)) => {
            *dialled = true;
            None
        }
        Some(Open::Known(LinkState::Offline)) if !*dialled => None,
        Some(
            Open::Known(LinkState::Connected | LinkState::AccountUnsupported | LinkState::Offline)
            | Open::Unknown(_),
        )
        | None => Some(standing(snapshot)),
    }
}

/// After a sign-in on a machine that admits by account: the line that says whether this machine
/// is reached, from `serve`'s answer, or from the file with no `serve`.
pub(super) async fn after_login(home: &Path, way: &mut Way) {
    if way.through_serve()
        && let Ok(snapshot) = way.call(AccountAsk::Status).await
        && let Ok(snapshot) = parse::<AuthSnapshot>(snapshot)
    {
        say(&turned_on(way, snapshot).await);
        return;
    }
    let folder = home.to_owned();
    let on = tokio::task::spawn_blocking(move || crate::remote::read(&folder)).await;
    if !matches!(on, Ok(Ok(true))) {
        say(TURN_ON);
    }
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken run is the test's failure"
)]
mod tests;
