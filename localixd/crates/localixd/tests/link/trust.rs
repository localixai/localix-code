//! The account's trust log with real daemons and the relay (`docs/trust.md`): the first
//! machine signs its genesis; another joins by the code it shows, typed on the first by the
//! command line or by ACP, or by an enrolment key once; a wrong code, a denial and a used key
//! let nothing in; a device removed is cut off at once, its open session with it; a relay that
//! answers nothing is said, and the sign-in still ends well.

use crate::members::{
    CUT_WITHIN, Machine, approved, asked, client, device_of, enroll_key, joined, keyed,
    one_request, reach, stands, state,
};
use crate::rig::{Rig, ran_ok};
use localixd_conformance::serve::{self, Acp, Admission, Linked, Login, Serve};
use localixd_conformance::{Failure, Home, Outcome, ensure};
use serde_json::json;
use std::net::TcpListener;

/// The account the rig's machine signed in to, as its link's bearer names it.
fn account(rig: &Rig) -> Result<String, Failure> {
    let dials = rig.relay.dials();
    let link = dials.iter().find(|dial| dial.path == "/v1/link");
    link.and_then(|dial| dial.account.clone())
        .ok_or_else(|| Failure(format!("no link dialled: {dials:?}")))
}

/// Signed in, the machine finds the account has no log and signs its genesis: it is the one
/// device, and the relay holds one entry.
pub(crate) fn link_trust_genesis(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let own = device_of(rig, &rig.home)?;
    let held = stands(rig, &rig.home, "member")?;
    let devices = held["devices"].as_array().cloned().unwrap_or_default();
    ensure(
        held["seq"] == 1
            && devices.len() == 1
            && devices[0]["device"] == own.as_str()
            && devices[0]["this"] == true,
        || format!("after the genesis: {held}"),
    )?;
    let seq = rig.relay.log_seq(&account(rig)?);
    ensure(seq == 1, || format!("the relay holds {seq} entries"))
}

/// A second machine asks; its code typed on the first lets it in. Both then hold one log (the
/// same fingerprint), list each other, and reach each other with `acp --machine`.
pub(crate) fn link_trust_approve_by_cli_and_reach(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = approved(rig)?;
    let (own, theirs) = (device_of(rig, &rig.home)?, other.device(rig)?);
    let (ours, its) = (state(rig, &rig.home)?, stands(rig, &other.home, "member")?);
    ensure(
        ours["fingerprint"] == its["fingerprint"] && ours["seq"] == 2 && its["seq"] == 2,
        || format!("two logs: {ours} {its}"),
    )?;
    for (home, device) in [(&rig.home, &theirs), (&other.home, &own)] {
        let listed = crate::machines::listed(rig, home)?;
        ensure(
            listed.len() == 1 && listed[0]["device"] == device.as_str(),
            || format!("machines: {listed:?}"),
        )?;
        let answer = reach(rig, home, device)?;
        let access = &answer["result"]["_meta"]["ai.localix/daemon"]["access"];
        ensure(access["device"].is_string(), || {
            format!("acp --machine {device}: {answer}")
        })?;
    }
    Ok(())
}

/// The same approval through ACP, as an app on the first machine gives it: the request listed
/// by `trust/requests`, the code typed into `trust/approve`.
pub(crate) fn link_trust_approve_by_acp(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = Machine::started(rig)?;
    let mut app: Acp = client(rig)?;
    let (login, code) = asked(rig, &other)?;
    let listed = app.request("_ai.localix/trust/requests", &json!({}))?;
    let requests = listed["result"]["requests"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    ensure(requests.len() == 1 && requests[0]["ready"] == true, || {
        format!("trust/requests: {listed}")
    })?;
    let answer = app.request("_ai.localix/trust/approve", &json!({ "code": code }))?;
    ensure(answer.get("result").is_some(), || {
        format!("trust/approve: {answer}")
    })?;
    joined(login)?;
    let changed = app
        .notes()
        .iter()
        .any(|note| note["method"] == "_ai.localix/trust/changed" && note["params"]["seq"] == 2);
    ensure(changed, || {
        format!("no trust/changed at 2: {:?}", app.notes())
    })
}

/// A code that is not the one shown lets nothing in: the command says so, the newcomer's login
/// ends saying so, and the log keeps its one entry.
pub(crate) fn link_trust_wrong_code(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = Machine::started(rig)?;
    let (login, code) = asked(rig, &other)?;
    let wrong = format!("{:06}", (code.parse::<u32>().unwrap_or(0) + 1) % 1_000_000);
    let refused = rig.command(&["devices", "approve", &wrong])?;
    ensure(
        refused.code == Some(1) && refused.stderr.contains("matches no request"),
        || format!("approve {wrong}: {refused:?}"),
    )?;
    let ended = login.ended()?;
    ensure(
        ended.code == Some(1) && ended.errors.contains("not the one shown here"),
        || format!("login ended {ended:?}"),
    )?;
    let seq = rig.relay.log_seq(&account(rig)?);
    ensure(seq == 1, || format!("the relay holds {seq} entries"))
}

/// `devices deny <rid>` ends the request: the newcomer's login says it was denied.
pub(crate) fn link_trust_deny(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = Machine::started(rig)?;
    let mut login = other.login(rig, &[])?;
    let asks = login.next(|line| line.starts_with("This machine asks to join").then_some(()));
    ensure(asks.is_some(), || {
        format!("no request: {:?}", login.heard())
    })?;
    let request = one_request(rig)?;
    let rid = request["rid"].as_str().unwrap_or_default();
    // After `--`: a request's id is random base64url, and one in 64 begins with `-`, which the
    // command line would read as an option.
    let denied = rig.command(&["devices", "deny", "--", rid])?;
    ran_ok(&denied, "devices deny")?;
    let ended = login.ended()?;
    ensure(
        ended.code == Some(1) && ended.errors.contains("denied"),
        || format!("login ended {ended:?}"),
    )
}

/// An enrolment key lets one machine in with no code; a second machine given the same key is
/// refused, and the log holds the key's add alone.
pub(crate) fn link_trust_enroll_key_once(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let key = enroll_key(rig, "ci")?;
    let first = Machine::started(rig)?;
    let login = first.login(rig, &["--enroll-key", &key])?;
    let ended = login.ended()?;
    ensure(ended.code == Some(0), || format!("the first: {ended:?}"))?;
    stands(rig, &first.home, "member")?;
    let second = Machine::started(rig)?;
    let env = [("LOCALIXD_ENROLL_KEY", key.as_str())];
    let login = Login::start(rig.binary(), &second.home, &rig.issuer, (&[], &env))?;
    let ended = login.ended()?;
    ensure(
        ended.code == Some(1) && ended.errors.contains("key"),
        || format!("the second: {ended:?}"),
    )?;
    let seq = rig.relay.log_seq(&account(rig)?);
    ensure(seq == 3, || format!("the relay holds {seq} entries"))
}

/// `devices remove` on the first machine: the relay cuts every socket of the one removed
/// (4410), so the session the first held open with it ends, and it is outside the log.
pub(crate) fn link_trust_remove_cuts_a_session(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = keyed(rig)?;
    let device = other.device(rig)?;
    let mut session = Acp::start(rig.binary(), &rig.home, &["acp", "--machine", &device])?;
    let removed = rig.command(&["devices", "remove", &device])?;
    ran_ok(&removed, "devices remove")?;
    ensure(session.ended_within(CUT_WITHIN), || {
        "the session with the removed machine is still open".into()
    })?;
    stands(rig, &other.home, "outside")?;
    let answer = reach(rig, &rig.home, &device)?;
    ensure(answer.get("error").is_some(), || {
        format!("reached after its removal: {answer}")
    })
}

/// A relay that answers nothing: `login` signs in, says the account's devices were not reached
/// and why, and ends well, rather than waiting for a code that cannot come; the log reads as not
/// known, with the reason beside it.
pub(crate) fn link_trust_unread_is_said(rig: &mut Rig) -> Outcome {
    let home = Home::new();
    let closed = TcpListener::bind("127.0.0.1:0")
        .and_then(|listener| listener.local_addr())
        .map_err(|error| Failure(format!("no free port: {error}")))?;
    let relay = format!("http://127.0.0.1:{}", closed.port());
    let linked = Linked::by(Admission::Log);
    serve::write_relay(&home, rig.issuer.url(), &relay, &linked)?;
    let _serve = Serve::start(rig.binary(), &home)?;
    let ended = Login::start(rig.binary(), &home, &rig.issuer, (&[], &[]))?.ended()?;
    let said = |start: &str| ended.said.iter().any(|line| line.starts_with(start));
    ensure(
        ended.code == Some(0) && said("The account's devices are not reached: "),
        || format!("login: {ended:?}"),
    )?;
    let held = state(rig, &home)?;
    ensure(
        held["standing"] == "unknown" && held["problem"].is_string(),
        || format!("the log unread: {held}"),
    )
}
