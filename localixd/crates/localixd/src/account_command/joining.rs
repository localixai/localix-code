//! This machine joining its account's devices, as `localixd login` and `localixd devices join`
//! follow it (`docs/trust.md`, "Enrolment"): with an enrolment key it joins at once; otherwise it
//! asks, and the command waits for `serve` to say where the request is, by its notifications
//! (`_ai.localix/trust/changed`, `_ai.localix/trust/request`): the code to type on a device of
//! the account once one shows the request, then the machine in the log, or why it is not.

use std::time::Duration;

use localixd_contracts::ext::notifications::{Notify as _, TrustChangedNote, TrustRequestNoteOf};
use localixd_contracts::ext::trust::{
    TrustEnded, TrustRequestNote, TrustSide, TrustStanding, TrustState,
};
use localixd_contracts::wire::Open;
use localixd_core::{AccountAsk, TrustAsk};

use super::way::Way;
use super::{parse, say};
use crate::trust::SIGNED_OUT;

/// How long the command waits for the request to end: its five minutes, and room.
const WAIT_MOST: Duration = Duration::from_mins(6);
/// How long a join waits for the log to be read after a sign-in.
const READ_MOST: Duration = Duration::from_secs(30);

/// What `login` says of an enrolment key by the log when no `serve` runs to take it.
pub(super) const KEY_WITH_NO_SERVE: &str = "an enrolment key is used through localixd serve, \
     which is not running, so nothing was signed in: start it with localixd serve --detach, then \
     run this again";

/// Before a sign-in begins, tells `serve` whether it comes with an enrolment key: the machine asks
/// to join by itself as soon as it is signed in, whatever becomes of this command, but not once
/// given a key; and without one the person asks, so a key given before counts no more. `Err` when
/// the key is no key or `serve` did not take it, for a machine set to admit `by_log`: by account
/// a key is of no use.
pub(super) async fn before_login(
    way: &mut Way,
    enroll_key: Option<&str>,
    by_log: bool,
) -> Result<(), String> {
    let call = AccountAsk::Trust(TrustAsk::Join {
        enroll_key: enroll_key.map(str::to_owned),
    });
    match way.call(call).await {
        // Signed out, as it is until the sign-in ends, `serve` refuses the call and keeps which it
        // was. The core says the kind of refusal before the words.
        Err(words) if enroll_key.is_some() && by_log && !words.ends_with(SIGNED_OUT) => Err(words),
        Ok(_) | Err(_) => Ok(()),
    }
}

/// After a sign-in through `serve`: joined with `enroll_key`, or the request followed until a
/// device of the account approves it. A relay that is off, or whose log cannot be read, is said,
/// not failed: the sign-in stands, and `devices join` asks once the relay answers.
pub(super) async fn after_login(way: &mut Way, enroll_key: Option<String>) -> Result<(), String> {
    if enroll_key.is_some() {
        return join(way, enroll_key).await;
    }
    let read = match way.call(AccountAsk::Trust(TrustAsk::State)).await {
        Ok(state) => read_first(way, parse(state)?).await,
        Err(words) => Err(words),
    };
    match read {
        Ok(state) => follow(way, state).await,
        Err(words) => {
            say(&format!(
                "The account's devices are not reached: {words}\n\
                 localixd devices join asks to join once the relay answers."
            ));
            Ok(())
        }
    }
}

/// `devices join`: with a key, joined at once; without, asked and followed. A key is given to
/// `serve` though the log was not read, so that the machine asks to join by it alone from then on.
pub(super) async fn join(way: &mut Way, enroll_key: Option<String>) -> Result<(), String> {
    let keyed = enroll_key.is_some();
    let mut unread = None;
    if keyed {
        let state = parse(way.call(AccountAsk::Trust(TrustAsk::State)).await?)?;
        unread = read_first(way, state).await.err();
    }
    let call = AccountAsk::Trust(TrustAsk::Join { enroll_key });
    let joined = way.call(call).await.map_err(|words| match unread {
        Some(unread) if !words.contains(&unread) => format!("{unread}\n{words}"),
        Some(_) | None => words,
    });
    let state: TrustState = parse(joined?)?;
    if keyed {
        return match state.standing {
            Open::Known(TrustStanding::Member) => {
                say("Joined the account's devices with the enrolment key.");
                Ok(())
            }
            Open::Known(_) | Open::Unknown(_) => {
                Err("the enrolment key did not join this machine".to_owned())
            }
        };
    }
    follow(way, state).await
}

/// Waits until `serve` has read the account's log since the sign-in: a key is checked against
/// the log, and a sign-in just made reaches the keeper of the log a moment after the command
/// that made it, with the relay's token after it. `Err` with why when the log could not be read.
async fn read_first(way: &mut Way, mut state: TrustState) -> Result<TrustState, String> {
    let deadline = tokio::time::sleep(READ_MOST);
    tokio::pin!(deadline);
    while state.standing == Open::Known(TrustStanding::Unknown) {
        if let Some(problem) = state.problem {
            return Err(problem);
        }
        let heard = tokio::select! {
            heard = way.notified(&[TrustChangedNote::NAME]) => heard,
            () = &mut deadline => {
                return Err("the account's trust log was not read from the relay in time: is \
                            localixd serve linked? (localixd link)".to_owned());
            }
        };
        let Some((_method, params)) = heard else {
            return Err("localixd stopped before the account's trust log was read".to_owned());
        };
        state = parse(params)?;
    }
    Ok(state)
}

/// Follows the request from `state` until it ends.
async fn follow(way: &mut Way, mut state: TrustState) -> Result<(), String> {
    let deadline = tokio::time::sleep(WAIT_MOST);
    tokio::pin!(deadline);
    let (mut asked, mut code) = (false, None::<String>);
    loop {
        match &state.standing {
            Open::Known(TrustStanding::Member) => {
                let first = state.devices.len() == 1;
                say(if first {
                    "This machine is the account's first device."
                } else {
                    "This machine is a device of the account."
                });
                if let Some(print) = state.fingerprint.filter(|_| !first) {
                    // Only a person can tell: the log a new machine reads first proves nothing of
                    // itself, where no enrolment key names it.
                    say(&format!(
                        "Trust log {print}, entry {}. The device that approved this machine shows \
                         the same: localixd devices.",
                        state.seq.get()
                    ));
                }
                return Ok(());
            }
            Open::Known(TrustStanding::Conflict | TrustStanding::Split) => {
                let problem = state.problem.unwrap_or_default();
                return Err(format!(
                    "the account's trust log is stopped: {problem} (localixd devices)"
                ));
            }
            Open::Known(TrustStanding::Joining) => {
                if !asked {
                    asked = true;
                    say(
                        "This machine asks to join the account's devices. On one of them, run\n\n  \
                         localixd devices requests\n\nand type there the code shown here.",
                    );
                }
                let shown = state
                    .joining
                    .as_ref()
                    .and_then(|joining| joining.code.clone());
                if let Some(shown) = shown.filter(|shown| code.as_ref() != Some(shown)) {
                    say(&format!("\nThe code: {shown}\n"));
                    code = Some(shown);
                }
            }
            Open::Known(TrustStanding::Outside) if asked => {
                return Err("the request ended: localixd devices join asks again".to_owned());
            }
            Open::Known(TrustStanding::Outside | TrustStanding::Unknown) | Open::Unknown(_) => {}
        }
        let names = [TrustChangedNote::NAME, TrustRequestNoteOf::NAME];
        let heard = tokio::select! {
            heard = way.notified(&names) => heard,
            () = &mut deadline => {
                return Err("no device of the account approved this machine in time: \
                            localixd devices join asks again".to_owned());
            }
            _ = tokio::signal::ctrl_c() => {
                return Err("stopped waiting; the request goes on until it ends".to_owned());
            }
        };
        let Some((method, params)) = heard else {
            return Err("localixd stopped before the request ended".to_owned());
        };
        if method == TrustChangedNote::NAME {
            state = parse(params)?;
        } else if let Ok(note) = serde_json::from_value::<TrustRequestNote>(params) {
            ended(&note)?;
        }
    }
}

/// This machine's request ended unfinished: why, in words.
fn ended(note: &TrustRequestNote) -> Result<(), String> {
    if note.side != Open::Known(TrustSide::Join) {
        return Ok(());
    }
    let why = match &note.ended {
        None | Some(Open::Known(TrustEnded::Added)) => return Ok(()),
        Some(Open::Known(TrustEnded::Denied)) => "a device of the account denied it",
        Some(Open::Known(TrustEnded::Mismatch)) => "the code typed was not the one shown here",
        Some(Open::Known(TrustEnded::Commitment)) => {
            "the other side's keys did not hold: someone may stand between the devices"
        }
        Some(Open::Known(TrustEnded::Timeout)) => "it was not approved in time",
        Some(Open::Known(TrustEnded::Accepted)) => "another device answered it",
        Some(Open::Known(TrustEnded::Limited)) => {
            "the account asked to join too often: wait a while"
        }
        Some(Open::Known(TrustEnded::Busy)) => "every device of the account was busy with another",
        Some(Open::Known(TrustEnded::Unavailable)) => "no device of the account could take it now",
        Some(Open::Known(TrustEnded::ApproverGone)) => {
            "the device that answered it could not finish"
        }
        Some(Open::Known(TrustEnded::TrustConflict)) => "the account's log refused the device",
        Some(Open::Known(TrustEnded::User) | Open::Unknown(_)) => "it was cancelled",
    };
    Err(format!(
        "the request ended: {why} (localixd devices join asks again)"
    ))
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken run is the test's failure"
)]
mod tests;
