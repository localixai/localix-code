//! `localixd remote on|off|status` (`docs/link.md`, "Remote access"): through the running
//! `serve` when one answers (`_ai.localix/remote/set`, then where the sign-in and the link
//! stand), else on `remote.json` alone, which the next `serve` (or the one starting, by its
//! folder's watch) follows. And the one line `login` ends with on a machine that admits by
//! account: whether this machine is reached now, and how to turn that on.

use std::path::Path;

use localixd_contracts::ext::account::{AuthSnapshot, AuthState};
use localixd_contracts::ext::remote::{LinkState, RemoteState};
use localixd_contracts::wire::Open;
use localixd_core::AccountAsk;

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
        say(&standing(&snapshot));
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

/// After a sign-in on a machine that admits by account: the line that says whether this machine
/// is reached, from `serve`'s answer, or from the file with no `serve`.
pub(super) async fn after_login(home: &Path, way: &mut Way) {
    if way.through_serve()
        && let Ok(snapshot) = way.call(AccountAsk::Status).await
        && let Ok(snapshot) = parse::<AuthSnapshot>(snapshot)
    {
        say(&standing(&snapshot));
        return;
    }
    let folder = home.to_owned();
    let on = tokio::task::spawn_blocking(move || crate::remote::read(&folder)).await;
    if !matches!(on, Ok(Ok(true))) {
        say(TURN_ON);
    }
}

#[cfg(test)]
mod tests {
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
}
