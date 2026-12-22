//! Enrolments the relay keeps, not the sockets they travel on (docs/link.md, "Enrolment"): a page
//! whose socket goes keeps its request, comes back with the identical one on a new socket, is
//! told where it stands (`held`) and ends it only by saying so (`cancel user`); a machine asking
//! to join whose link drops asks again with the identical request and is let in by the code it
//! showed, the approving machine adding it by the request's `rid`; a machine that
//! cannot take one more request declines it for itself (`busy`) rather than going silent; and a
//! machine asking to join past the account's bound is told `limited`, and `trust/state` says when
//! to ask again (`joinRetryAt`).

use crate::members::{Machine, asked, joined, one_request, state};
use crate::rig::{LINK_WITHIN, Rig, ran_ok};
use crate::web::{Asking, ORIGIN, ask, asking, failed, step};
use localixd_conformance::relay::page::read_text;
use localixd_conformance::serve;
use localixd_conformance::{Failure, Outcome, ensure};
use localixd_trust::enroll::Out;
use localixd_trust::frames::{self, Frame, Reason};
use tokio_tungstenite::tungstenite::Message;

/// How many requests of other devices the machine answers in five minutes (`trust/kept.rs`).
const ANSWERS_MOST: u8 = 8;

/// How many requests the rig's machine lists.
fn listed(rig: &Rig) -> usize {
    rig.command(&["devices", "requests", "--json"])
        .ok()
        .and_then(|ran| serde_json::from_str::<serde_json::Value>(&ran.stdout).ok())
        .and_then(|listed| listed["requests"].as_array().map(Vec::len))
        .unwrap_or(0)
}

/// A page's socket goes with its request listed (a reload): the request stays. On a new socket
/// the identical request is told where it stands; the page's own `cancel` ends it.
pub(crate) fn link_web_page_gone_keeps_its_request(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let Asking {
        page,
        ws,
        mut newcomer,
        ..
    } = asking(rig, 47)?;
    drop(ws);
    let (ticket, _) =
        (page.ticket(&serde_json::json!({ "purpose": "enroll" }), ORIGIN)?).map_err(failed)?;
    let mut ws = page.open("/v1/enroll", &ticket, ORIGIN)?.map_err(failed)?;
    page.prove(&mut ws)?;
    let Some(Out::Send(again)) = newcomer.resume() else {
        return Err(Failure("the page had nothing to ask again".into()));
    };
    ws.send(Message::Text(again.write().into()))
        .map_err(failed)?;
    let held = read_text(&mut ws).ok_or_else(|| Failure("nothing came".into()))?;
    ensure(held.starts_with(r#"{"enroll":{"held""#), || {
        format!("the first step was not held: {held}")
    })?;
    ensure(listed(rig) == 1, || "the request was not kept".into())?;
    for out in newcomer.cancel() {
        if let Out::Send(frame) = out {
            ws.send(Message::Text(frame.write().into()))
                .map_err(failed)?;
        }
    }
    let emptied = serve::eventually(LINK_WITHIN, || listed(rig) == 0);
    ensure(emptied, || "the machine still lists it".into())
}

/// The machine answered as many requests as it does in a while; the next it declines for itself
/// (`busy`), and since no other device of the account holds a link, the relay ends it so. Once its
/// person approves one of them it answers again.
pub(crate) fn link_trust_a_full_machine_declines_as_busy(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = Machine::started(rig)?;
    let (login, code) = asked(rig, &other)?;
    let mut held = Vec::new();
    for seed in 1..ANSWERS_MOST {
        held.push(ask(rig, 100 + seed)?);
    }
    let most = usize::from(ANSWERS_MOST);
    let all = serve::eventually(LINK_WITHIN, || listed(rig) == most);
    ensure(all, || format!("the machine lists {}", listed(rig)))?;
    let Asking { mut ws, .. } = ask(rig, 100 + ANSWERS_MOST)?;
    let ended = step(&mut ws).ok_or_else(|| Failure("nothing came".into()))?;
    let heard = frames::read(&ended).ok_or_else(|| Failure(format!("not a step: {ended}")))?;
    ensure(
        matches!(
            heard.frame,
            Frame::Cancel {
                reason: Reason::Busy,
                ..
            }
        ),
        || format!("not declined as busy: {ended}"),
    )?;
    ensure(listed(rig) == most, || {
        "the requests it held were touched".into()
    })?;
    let approved = rig.command(&["devices", "approve", &code])?;
    ran_ok(&approved, "devices approve")?;
    joined(login)?;
    held.push(ask(rig, 120)?);
    // The one approved is gone from the list, and the new one is answered in its place.
    let again = serve::eventually(LINK_WITHIN, || listed(rig) == most);
    ensure(again, || format!("after an approval: {}", listed(rig)))
}

/// The account takes one request in the relay's window; a page took it, so the machine asking to
/// join is told `limited`, says so, and its state says when the relay takes one again.
pub(crate) fn link_trust_limited_says_when_to_ask_again(rig: &mut Rig) -> Outcome {
    rig.enrolment_requests(1)?;
    rig.linked()?;
    let _page = asking(rig, 61)?;
    let other = Machine::started(rig)?;
    let login = other.login(rig, &[])?;
    let ended = login.ended()?;
    ensure(ended.errors.contains("asked to join too often"), || {
        format!("login ended {ended:?}")
    })?;
    let mut last = serde_json::Value::Null;
    let told = serve::eventually(LINK_WITHIN, || {
        last = state(rig, &other.home).unwrap_or_default();
        last["joinRetryAt"].is_string()
    });
    ensure(told, || format!("no joinRetryAt: {last}"))
}

/// A machine asking to join, its code shown, loses its link (the relay restarts its sockets):
/// back, it asks again with the identical request, so the rig's machine still lists one, and the
/// code it showed lets it in.
pub(crate) fn link_trust_a_dropped_link_keeps_the_request(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = Machine::started(rig)?;
    let (login, code) = asked(rig, &other)?;
    rig.relay.restart(200);
    // Each machine dialled once before, and once again since.
    rig.relay.wait_link(4, LINK_WITHIN)?;
    one_request(rig)?;
    ensure(listed(rig) == 1, || "a second request was made".into())?;
    let approved = rig.command(&["devices", "approve", &code])?;
    ran_ok(&approved, "devices approve")?;
    joined(login)
}

/// A machine asking to join is denied while its network is gone, and its link then ends with no
/// close frame: back, it asks again as after a close, so it is told it was denied, rather than
/// left waiting on its deadline.
pub(crate) fn link_trust_a_link_cut_without_a_close_asks_again(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = Machine::started(rig)?;
    let (login, _code) = asked(rig, &other)?;
    let request = one_request(rig)?;
    rig.relay.go_silent_for(&other.device(rig)?);
    let rid = request["rid"].as_str().unwrap_or_default();
    // After `--`: a request's id may begin with `-`.
    let denied = rig.command(&["devices", "deny", "--", rid])?;
    ran_ok(&denied, "devices deny")?;
    let ended = serve::eventually(LINK_WITHIN, || listed(rig) == 0);
    ensure(ended, || "the request is still listed".into())?;
    rig.relay.half_close();
    rig.relay.wait_link(4, LINK_WITHIN)?;
    let ended = login.ended()?;
    ensure(
        ended.code == Some(1) && ended.errors.contains("denied"),
        || format!("login ended {ended:?}"),
    )
}
