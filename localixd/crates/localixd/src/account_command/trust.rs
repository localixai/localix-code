//! `localixd devices` with no command, and its trust log's commands (`docs/trust.md`): the
//! account's devices as the log holds them, the requests to join waiting here, a request
//! approved by the code its device shows, a device removed or renamed, an enrolment key for a
//! machine with no screen, this machine asking to join, and the log started over. Only a running
//! `serve` holds the log, so each goes through it as the device `local`.

use std::fmt::Write as _;
use std::path::Path;

use localixd_contracts::ext::machines::MachineId;
use localixd_contracts::ext::roles::RoleGrant;
use localixd_contracts::ext::trust::{
    RequestId, TrustEnrollKeyResult, TrustRequestsResult, TrustStanding, TrustState,
};
use localixd_contracts::ids::ProfileName;
use localixd_contracts::wire::Open;
use localixd_core::{AccountAsk, TrustAsk};

use super::way::Way;
use super::{parse, say};

/// What is said when no `serve` runs.
const NO_SERVE: &str = "the account's devices are kept by localixd serve, which is not running: \
                        start it: localixd serve";

/// A trust log's command.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TrustCommand {
    /// `devices [--json]`.
    Show {
        /// As JSON.
        json: bool,
    },
    /// `devices requests [--json]`.
    Requests {
        /// As JSON.
        json: bool,
    },
    /// `devices approve <code> [--rid <rid>] [--profile <name> | --no-role]`.
    Approve {
        /// The code the other device shows.
        code: String,
        /// The request, when more than one waits.
        rid: Option<String>,
        /// The role the device that joins gets on this machine; [`JOINED_ROLE`] without it.
        profile: Option<String>,
        /// It gets no role here (`--no-role`).
        no_role: bool,
    },
    /// `devices deny <rid|name>`.
    Deny {
        /// The request's id, or its device's name.
        which: String,
    },
    /// `devices remove <id>`.
    Remove {
        /// The device's id.
        device: String,
    },
    /// `devices rename <id> <name>`.
    Rename {
        /// The device's id.
        device: String,
        /// Its new name.
        name: String,
    },
    /// `devices enroll-key --label <label> [--ttl <time>]`.
    EnrollKey {
        /// What it is for.
        label: String,
        /// How long it may be used: seconds, or `30m`, `1h`, `24h`.
        ttl: Option<String>,
    },
    /// `devices join [--enroll-key <key>]`.
    Join {
        /// An enrolment key.
        enroll_key: Option<String>,
    },
    /// `devices trust-reset`.
    Reset,
}

async fn serve(home: &Path) -> Result<Way, String> {
    Way::serve(home).await?.ok_or_else(|| NO_SERVE.to_owned())
}

async fn trust(way: &mut Way, ask: TrustAsk) -> Result<serde_json::Value, String> {
    way.call(AccountAsk::Trust(ask)).await
}

/// The role `profile` names, as an approval gives it: every folder and harness.
fn role(profile: &str) -> Result<Box<RoleGrant>, String> {
    let profile = ProfileName::try_from(profile.to_owned()).map_err(|error| error.to_string())?;
    Ok(Box::new(RoleGrant {
        profile,
        folders: None,
        harnesses: None,
    }))
}

/// The role a device approved on this machine gets when the command names none: what the page's
/// dialog offers too, so a person who types the code the page shows lets it work.
const JOINED_ROLE: &str = "work";

/// The role an approval asks: the one named, none for `--no-role`, else [`JOINED_ROLE`].
fn role_asked(profile: Option<&str>, no_role: bool) -> Result<Option<&str>, String> {
    match (profile, no_role) {
        (Some(_), true) => Err("--profile and --no-role ask for two things: give one".to_owned()),
        (Some(profile), false) => Ok(Some(profile)),
        (None, true) => Ok(None),
        (None, false) => Ok(Some(JOINED_ROLE)),
    }
}

/// What an approval says: the device joined, and its role here or how to give it one.
fn approved(joined: &serde_json::Value, profile: Option<&str>) -> String {
    let device = joined["device"].as_str().unwrap_or("the device");
    let here = match (profile, joined["grantError"].as_str()) {
        (Some(_), Some(why)) => format!("its role here was not kept: {why}"),
        (Some(profile), None) => format!("it has the role {profile} here"),
        (None, _) => {
            format!("it has no role here yet: localixd devices set {device} --profile work")
        }
    };
    format!("Approved: {device} is in the account's trust log; {here}.")
}

/// Runs a trust log's command.
pub(super) async fn run(home: &Path, command: TrustCommand) -> Result<(), String> {
    let mut way = serve(home).await?;
    match command {
        TrustCommand::Show { json } => {
            let state = trust(&mut way, TrustAsk::State).await?;
            if json {
                say(&state.to_string());
            } else {
                say(&shown(&parse(state)?));
            }
        }
        TrustCommand::Requests { json } => requests(&mut way, json).await?,
        TrustCommand::Approve {
            code,
            rid,
            profile,
            no_role,
        } => {
            let rid = rid.as_deref().map(request_id).transpose()?;
            let profile = role_asked(profile.as_deref(), no_role)?;
            let grant = profile.map(role).transpose()?;
            let joined = trust(&mut way, TrustAsk::Approve { code, rid, grant }).await?;
            say(&approved(&joined, profile));
        }
        TrustCommand::Deny { which } => {
            let rid = which_request(&mut way, &which).await?;
            trust(&mut way, TrustAsk::Deny(rid)).await?;
            say("Denied.");
        }
        TrustCommand::Remove { device } => {
            let device = machine_id(&device)?;
            trust(&mut way, TrustAsk::Remove(device.clone())).await?;
            say(&format!(
                "Removed {device}: its connections here are closed, and the relay closes its own."
            ));
        }
        TrustCommand::Rename { device, name } => {
            let device = machine_id(&device)?;
            trust(&mut way, TrustAsk::Rename { device, name }).await?;
            say("Renamed.");
        }
        TrustCommand::EnrollKey { label, ttl } => {
            if label.trim().is_empty() {
                return Err("--label <label> says what the key is for".to_owned());
            }
            let ttl_seconds = ttl.as_deref().map(seconds).transpose()?;
            let made = trust(&mut way, TrustAsk::EnrollKey { label, ttl_seconds }).await?;
            let made: TrustEnrollKeyResult = parse(made)?;
            say(&made.key);
            say(&format!(
                "\nShown once. On the new machine: localixd login --enroll-key <the key above> \
                 (or LOCALIXD_ENROLL_KEY). It joins once, until {}.",
                made.expires_at
            ));
        }
        TrustCommand::Join { enroll_key } => super::joining::join(&mut way, enroll_key).await?,
        TrustCommand::Reset => {
            let state = trust(&mut way, TrustAsk::Reset).await?;
            say("The trust log kept here is forgotten and read again from the relay.");
            say(&shown(&parse(state)?));
        }
    }
    Ok(())
}

async fn requests(way: &mut Way, json: bool) -> Result<(), String> {
    let listed = trust(way, TrustAsk::Requests).await?;
    if json {
        say(&listed.to_string());
        return Ok(());
    }
    let listed: TrustRequestsResult = parse(listed)?;
    if listed.requests.is_empty() {
        say("No device asks to join.");
        return Ok(());
    }
    for request in &listed.requests {
        let ready = if request.ready {
            "shows its code"
        } else {
            "asked; its code comes next"
        };
        say(&format!(
            "{}  {} ({})  {}",
            request.rid, request.name, request.platform, ready
        ));
    }
    say("\nType the code the new device shows: localixd devices approve <code>");
    Ok(())
}

/// The request `which` names: its id, or the one request of a device of that name.
async fn which_request(way: &mut Way, which: &str) -> Result<RequestId, String> {
    if let Ok(rid) = RequestId::try_from(which.to_owned()) {
        return Ok(rid);
    }
    let listed: TrustRequestsResult = parse(trust(way, TrustAsk::Requests).await?)?;
    let mut named = listed
        .requests
        .into_iter()
        .filter(|each| each.name == which);
    match (named.next(), named.next()) {
        (Some(one), None) => Ok(one.rid),
        (Some(_), Some(_)) => Err(format!(
            "more than one request is from {which}: name it by its id (localixd devices requests)"
        )),
        (None, _) => Err(format!(
            "no request is from {which}: localixd devices requests"
        )),
    }
}

/// The log as `localixd devices` says it.
pub(super) fn shown(state: &TrustState) -> String {
    let mut text = match &state.standing {
        Open::Known(TrustStanding::Member) => "This machine is a device of the account.".to_owned(),
        Open::Known(TrustStanding::Joining) => "This machine asks to join the account.".to_owned(),
        Open::Known(TrustStanding::Outside) => {
            "This machine is not a device of the account: localixd devices join asks.".to_owned()
        }
        Open::Known(TrustStanding::Conflict | TrustStanding::Split) => {
            "The trust log is stopped by a problem.".to_owned()
        }
        Open::Known(TrustStanding::Unknown) | Open::Unknown(_) => {
            "No trust log is known: localixd login signs this machine in.".to_owned()
        }
    };
    if let Some(print) = &state.fingerprint {
        let _infallible = write!(text, "\nTrust log {print}, entry {}", state.seq.get());
    }
    for device in &state.devices {
        let this = if device.this { "  this machine" } else { "" };
        let _infallible = write!(
            text,
            "\n  {}  {} ({}){this}",
            device.device, device.name, device.platform
        );
    }
    for key in &state.enroll_keys {
        let _infallible = write!(
            text,
            "\n  {}  enrolment key {}, until {}",
            key.device, key.label, key.expires_at
        );
    }
    if let Some(code) = state
        .joining
        .as_ref()
        .and_then(|joining| joining.code.as_ref())
    {
        let _infallible = write!(
            text,
            "\nThe code to type on a device of the account: {code}"
        );
    }
    if let Some(problem) = &state.problem {
        let _infallible = write!(
            text,
            "\nProblem: {problem}\nlocalixd devices trust-reset starts the log over from the relay's."
        );
    }
    text
}

fn machine_id(device: &str) -> Result<MachineId, String> {
    MachineId::try_from(device.to_owned()).map_err(|_not| {
        format!("{device} is not a device id: 32 lower-case hex characters, as localixd devices lists them")
    })
}

fn request_id(rid: &str) -> Result<RequestId, String> {
    RequestId::try_from(rid.to_owned()).map_err(|_not| {
        format!("{rid} is not a request id, as localixd devices requests lists them")
    })
}

/// A time to live in seconds: a number of seconds, or of minutes or hours with `m` or `h`.
fn seconds(text: &str) -> Result<u64, String> {
    let (number, unit) = match text.strip_suffix('h') {
        Some(hours) => (hours, 3600),
        None => match text.strip_suffix('m') {
            Some(minutes) => (minutes, 60),
            None => (text.strip_suffix('s').unwrap_or(text), 1),
        },
    };
    number
        .parse::<u64>()
        .ok()
        .and_then(|number| number.checked_mul(unit))
        .ok_or_else(|| format!("{text} is not a time: 3600, 30m or 1h"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_approval_gives_work_unless_it_names_a_role_or_none() {
        assert_eq!(role_asked(None, false), Ok(Some("work")));
        assert_eq!(role_asked(Some("owner"), false), Ok(Some("owner")));
        assert_eq!(role_asked(None, true), Ok(None));
        assert!(role_asked(Some("owner"), true).is_err());
    }

    #[test]
    fn a_time_to_live_is_seconds_minutes_or_hours() {
        assert_eq!(seconds("3600"), Ok(3600));
        assert_eq!(seconds("90s"), Ok(90));
        assert_eq!(seconds("30m"), Ok(1800));
        assert_eq!(seconds("24h"), Ok(86_400));
        assert!(seconds("an hour").is_err());
        assert!(seconds("h").is_err());
    }
}
