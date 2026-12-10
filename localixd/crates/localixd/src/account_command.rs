//! `localixd login [--code]`, `logout`, `account` and `machines`: the person's Localix Account on
//! this machine (`docs/account.md`) and its other machines ([`machines`]). Each goes through the
//! running `serve` of the folder when there is one, so the daemon holds the one sign-in; with
//! none, `login` and `logout` run the keeper in the command, `account` reads what `account.json`
//! keeps, and `machines` says to start `serve`, which holds the relay's token. What each prints and its exit code are
//! the command's contract: 0 done, 1 refused or failed (said on stderr).

mod machines;
mod way;

use std::fmt::Write as _;
use std::io::Write as _;
use std::path::Path;
use std::process::ExitCode;

use localixd_contracts::ext::account::{
    AttemptId, AuthBeginResult, AuthEndedWhy, AuthHow, AuthSignOutResult, AuthSnapshot, AuthState,
    NeedsLoginReason,
};
use localixd_contracts::time::Timestamp;
use localixd_contracts::wire::Open;
use localixd_core::AccountAsk;
use localixd_os::{Machine as _, Native, Places as _};

use way::Way;

/// What the command line asked of the account.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AccountCommand {
    /// `login [--code]`.
    Login {
        /// Sign in with a code typed on any device, for a machine with no browser.
        code: bool,
    },
    /// `logout`.
    Logout,
    /// `account`.
    Show,
    /// `machines [--json]`.
    Machines {
        /// As JSON.
        json: bool,
    },
    /// `machines pair <device> <code>`.
    Pair {
        /// The machine's device id.
        device: String,
        /// The code its `devices add` showed.
        code: String,
    },
}

fn say(text: &str) {
    drop(writeln!(std::io::stdout(), "{text}"));
}

/// Runs the command; its exit code.
pub fn run(command: AccountCommand) -> ExitCode {
    let env: std::collections::BTreeMap<String, String> = Native::environment();
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|error| error.to_string());
    let outcome = runtime.and_then(|runtime| {
        let home = crate::boot::home(&env).map_err(|error| error.to_string())?;
        runtime.block_on(async {
            match command {
                AccountCommand::Login { code } => login(&home, code).await,
                AccountCommand::Logout => logout(&home).await,
                AccountCommand::Show => show(&home).await,
                AccountCommand::Machines { json } => machines::list(&home, json).await,
                AccountCommand::Pair { device, code } => {
                    machines::pair(&home, &device, &code).await
                }
            }
        })
    });
    match outcome {
        Ok(()) => ExitCode::SUCCESS,
        Err(said) => {
            drop(writeln!(std::io::stderr(), "localixd: {said}"));
            ExitCode::from(1)
        }
    }
}

/// Where the sign-in stands, from `serve` or from the file.
async fn show(home: &Path) -> Result<(), String> {
    let snapshot = if let Some(mut way) = Way::serve(home).await? {
        parse(way.call(AccountAsk::Status).await?)?
    } else {
        let settings = crate::boot::daemon_settings(home).map_err(|error| error.to_string())?;
        crate::account::AccountKeeper::kept(home, settings.account.issuer())
    };
    say(&standing(&snapshot));
    Ok(())
}

/// Signs in: begins an attempt, says where the person goes, and waits for its end.
async fn login(home: &Path, code: bool) -> Result<(), String> {
    let mut way = Way::open(home).await?;
    let now: AuthSnapshot = parse(way.call(AccountAsk::Status).await?)?;
    if now.state == Open::Known(AuthState::SignedIn) {
        return Err(format!(
            "already signed in as {}; localixd logout first",
            who(&now)
        ));
    }
    let how = if code {
        AuthHow::Code
    } else {
        AuthHow::Browser
    };
    let begun: AuthBeginResult = parse(way.call(AccountAsk::Begin(how)).await?)?;
    match &begun.user_code {
        Some(user_code) => say(&format!(
            "On any device, open {}\nand enter the code {user_code}",
            begun.url
        )),
        None => say(&format!(
            "Open this address in a browser on this machine to sign in:\n\n  {}\n",
            begun.url
        )),
    }
    let offset = tokio::task::spawn_blocking(Native::utc_offset_minutes)
        .await
        .ok()
        .flatten();
    say(&format!(
        "Waiting until {}…",
        clock(&begun.expires_at, offset)
    ));
    let waited = tokio::select! {
        ended = ending(&mut way, &begun.attempt_id) => ended,
        _ = tokio::signal::ctrl_c() => {
            drop(way.call(AccountAsk::Cancel(begun.attempt_id.clone())).await);
            return Err("the sign-in was cancelled".to_owned());
        }
    };
    let signed = waited?;
    say(&format!("Signed in as {}.", who(&signed)));
    if let Some(problem) = &signed.problem {
        say(&format!("But: {problem}"));
    }
    if !way.through_serve() {
        say("No localixd serve runs: it takes the sign-in up when it starts.");
    }
    Ok(())
}

/// Waits for `attempt` to end: the snapshot signed in, or why it did not.
async fn ending(way: &mut Way, attempt: &AttemptId) -> Result<AuthSnapshot, String> {
    while let Some(snapshot) = way.changed().await {
        if snapshot.state == Open::Known(AuthState::SignedIn) {
            return Ok(snapshot);
        }
        if let Some(ended) = snapshot.ended.filter(|ended| ended.attempt_id == *attempt) {
            let why = match ended.why {
                Open::Known(AuthEndedWhy::Cancelled) => "was cancelled",
                Open::Known(AuthEndedWhy::Replaced) => "was replaced by another",
                Open::Known(AuthEndedWhy::Expired) => "expired",
                Open::Known(AuthEndedWhy::Denied) => "was declined",
                Open::Known(AuthEndedWhy::Failed) | Open::Unknown(_) => "did not finish",
            };
            let words = ended.message.map(|words| format!(": {words}"));
            return Err(format!("the sign-in {why}{}", words.unwrap_or_default()));
        }
    }
    Err("localixd stopped before the sign-in ended".to_owned())
}

/// Signs out here, and at the issuer when it can be reached.
async fn logout(home: &Path) -> Result<(), String> {
    let mut way = Way::open(home).await?;
    let now: AuthSnapshot = parse(way.call(AccountAsk::Status).await?)?;
    let signed_in = now.state == Open::Known(AuthState::SignedIn);
    if now.state == Open::Known(AuthState::SignedOut) {
        say("Not signed in.");
        return Ok(());
    }
    let done: AuthSignOutResult = parse(way.call(AccountAsk::SignOut).await?)?;
    say("Signed out.");
    if signed_in && !done.revoked {
        let why = done
            .message
            .unwrap_or_else(|| "it could not be reached".to_owned());
        say(&format!(
            "The account server was not told ({why}); the sign-in is forgotten here."
        ));
    }
    Ok(())
}

/// `at` as a clock on this machine shows it, `14:05`, by the zone's `offset` in minutes; in UTC,
/// said so, when the system did not say its zone.
fn clock(at: &Timestamp, offset: Option<i32>) -> String {
    let Some(millis) = at.unix_millis() else {
        return at.to_string();
    };
    let minutes = i64::try_from(millis / 60_000).unwrap_or(0);
    let local = minutes + i64::from(offset.unwrap_or(0));
    let of_day = local.rem_euclid(24 * 60);
    let shown = format!("{:02}:{:02}", of_day / 60, of_day % 60);
    if offset.is_some() {
        shown
    } else {
        format!("{shown} UTC")
    }
}

fn parse<T: serde::de::DeserializeOwned>(value: serde_json::Value) -> Result<T, String> {
    serde_json::from_value(value).map_err(|error| format!("an answer unlike the contract: {error}"))
}

/// Who is signed in: the address, else the name, else the account's id.
fn who(snapshot: &AuthSnapshot) -> String {
    snapshot
        .account
        .as_ref()
        .map_or_else(String::new, |account| {
            (account.email.clone())
                .or_else(|| account.name.clone())
                .unwrap_or_else(|| account.subject.clone())
        })
}

/// Where the sign-in stands, in words.
fn standing(snapshot: &AuthSnapshot) -> String {
    let mut text = match &snapshot.state {
        Open::Known(AuthState::SignedIn) => format!("Signed in as {}.", who(snapshot)),
        Open::Known(AuthState::SigningIn) => {
            let at = snapshot
                .attempt
                .as_ref()
                .map(|attempt| attempt.url.as_str());
            format!("Signing in: waiting at {}.", at.unwrap_or("the issuer"))
        }
        Open::Known(AuthState::NeedsLogin) => {
            let why = match snapshot.reason {
                Some(Open::Known(NeedsLoginReason::IssuerChanged)) => "the account server changed",
                Some(Open::Known(NeedsLoginReason::RefreshRefused) | Open::Unknown(_)) | None => {
                    "the account server ended the sign-in"
                }
            };
            format!(
                "Signed out of {}: {why}. Run localixd login.",
                who(snapshot)
            )
        }
        Open::Known(AuthState::SignedOut) | Open::Unknown(_) => {
            "Not signed in. Run localixd login.".to_owned()
        }
    };
    if let Some(problem) = &snapshot.problem {
        let _infallible = write!(text, "\nProblem: {problem}");
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sign_ins_end_is_said_on_the_machines_own_clock() {
        let at = Timestamp::try_from("2026-12-10T23:50:30.000Z".to_owned()).unwrap();
        assert_eq!(clock(&at, Some(120)), "01:50");
        assert_eq!(clock(&at, Some(-330)), "18:20");
        assert_eq!(clock(&at, Some(0)), "23:50");
        assert_eq!(clock(&at, None), "23:50 UTC");
    }
}
