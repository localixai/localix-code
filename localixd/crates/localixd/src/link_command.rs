//! `localixd link --status` and `identity`: how the link to the relay fares, read from the
//! running daemon's `link.status.json`, and this machine's two keys, as another machine or a
//! browser shows them once paired. The link itself is `serve`'s, up while the person is signed in
//! (`localixd login`); nothing here changes it. What each prints and its exit code are the
//! command's contract.

use std::io::Write as _;
use std::path::Path;
use std::process::ExitCode;

use localixd_link::status::State;
use localixd_os::{Native, Places as _};

use crate::link::files;

mod wait;

/// How to start the daemon: a foreground process the person keeps running (tmux, screen).
const START_HINT: &str = "start localixd: localixd serve";

/// What the command line asked of the link.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinkCommand {
    /// `link --status`; `link` alone, without it, is a usage error.
    Status {
        /// `--status`.
        asked: bool,
    },
    /// `identity`.
    Identity,
}

/// One line on stdout; nothing more can be said when it is gone.
fn say(text: &str) {
    drop(writeln!(std::io::stdout(), "{text}"));
}

/// Runs the command; its exit code (a refusal said on stderr, exit 1; a usage error, exit 2).
pub fn run(command: LinkCommand) -> ExitCode {
    if command == (LinkCommand::Status { asked: false }) {
        let said = "localixd link --status says how the link fares; localixd login links this \
                    machine";
        drop(writeln!(std::io::stderr(), "{said}"));
        return ExitCode::from(2);
    }
    let env: std::collections::BTreeMap<String, String> = Native::environment();
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build();
    let outcome = runtime
        .map_err(|error| error.to_string())
        .and_then(|runtime| {
            let home = crate::boot::home(&env).map_err(|error| error.to_string())?;
            runtime.block_on(async {
                match command {
                    LinkCommand::Status { .. } => link_status(&home).await,
                    LinkCommand::Identity => identity(&home),
                }
            })
        });
    match outcome {
        Ok(code) => ExitCode::from(code),
        Err(said) => {
            drop(writeln!(std::io::stderr(), "{said}"));
            ExitCode::from(1)
        }
    }
}

/// `localixd link --status`: exit 0 when the link is up, else 1.
async fn link_status(home: &Path) -> Result<u8, String> {
    let settings = crate::boot::daemon_settings(home).map_err(|error| error.to_string())?;
    let Some(relay) = settings.relay.relay() else {
        say("relay: off ([relay] enabled = false in daemon.toml)");
        return Ok(1);
    };
    let origin = relay.address();
    say(&format!("relay: {} ({origin})", files::host_of(&origin)));
    if !wait::answers(home).await {
        say(&format!(
            "not connected: localixd is not running; {START_HINT}"
        ));
        return Ok(1);
    }
    let status = wait::read_status(home);
    let same = status
        .as_ref()
        .filter(|status| status.url.as_deref() == Some(origin.as_str()));
    match same.map(|status| (state(status.state), status)) {
        None => say("not connected: not signed in; localixd login links this machine"),
        Some((None, _)) => say("connecting"),
        Some((Some(state), status)) => say(&format!(
            "connection: {state} since {}",
            since(status.since.as_str())
        )),
    }
    if let Some(error) = status
        .as_ref()
        .and_then(|status| status.last_error.as_ref())
    {
        say(&format!(
            "last error: {} ({})",
            error.reason,
            error.at.as_str()
        ));
    }
    Ok(u8::from(
        !same.is_some_and(|status| status.state == State::Up),
    ))
}

/// A link's state as `link --status` says it; none for one not begun.
const fn state(state: State) -> Option<&'static str> {
    match state {
        State::Off => None,
        State::Up => Some("up"),
        State::Down => Some("down"),
        State::Replaced => Some("replaced by a newer link of this machine"),
    }
}

/// A moment as `link --status` says it: `2026-11-28 10:00:00 UTC`.
fn since(at: &str) -> String {
    let spaced = at.replacen('T', " ", 1);
    match spaced.rfind('.') {
        Some(dot) if spaced.ends_with('Z') => {
            format!("{} UTC", spaced.get(..dot).unwrap_or(&spaced))
        }
        _ => spaced,
    }
}

/// `localixd identity`: the Noise key's fingerprint and the device id; exit 1 before `serve`
/// made them.
fn identity(home: &Path) -> Result<u8, String> {
    let noise = crate::identity::read(home).map_err(|error| error.to_string())?;
    let device = crate::identity::read_device(home).map_err(|error| error.to_string())?;
    let (Some(noise), Some(device)) = (noise, device) else {
        say("no keys yet: localixd serve makes them");
        return Ok(1);
    };
    say(&format!("key: {}", crate::identity::fingerprint(&noise)));
    say(&format!("device: {}", device.id()));
    Ok(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_status_moment_reads_as_utc_and_every_state_has_its_words() {
        assert_eq!(since("2026-11-28T10:00:00.123Z"), "2026-11-28 10:00:00 UTC");
        assert_eq!(state(State::Off), None);
        assert_eq!(state(State::Up), Some("up"));
        assert!(state(State::Replaced).is_some_and(|words| words.starts_with("replaced")));
    }
}
