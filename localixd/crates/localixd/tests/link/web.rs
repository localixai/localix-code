//! A page at a real daemon through the relay (docs/link.md, "A browser"): it enrols in
//! the account's trust log by the code the machine is shown and types, over its restricted
//! socket `/v1/enroll`, then reaches the machine with a ticket; a page removed from the log
//! between its ticket and its proof is refused there, and one silent after an `acc` is
//! cancelled. The page's side of the enrolment is the daemon's own newcomer machine
//! (`localixd_trust::enroll::Newcomer`), as a browser's port of it must behave.

use crate::members::{device_of, one_request, stands};
use crate::rig::{LINK_WITHIN, Rig, ran_ok};
use localixd_conformance::relay::page::{Page, closed_with, read_text};
use localixd_conformance::serve;
use localixd_conformance::{Failure, Outcome, ensure};
use localixd_contracts::time::Now;
use localixd_e2e::device::DeviceKey;
use localixd_e2e::{KeyPair, random};
use localixd_trust::enroll::{Newcomer, Out};
use localixd_trust::frames::{self, Frame};
use localixd_trust::relay::read_page;
use localixd_trust::{KeyId, Limit, State, Text};
use serde_json::json;
use std::net::TcpStream;
use std::time::{Duration, Instant};
use tokio_tungstenite::tungstenite::{Message, WebSocket};

/// The origin the rig's relay serves the page from.
pub(crate) const ORIGIN: &str = "https://web.localix.test";

/// The account the rig's machine signed in to, as its link's bearer names it.
fn account(rig: &Rig) -> Result<String, Failure> {
    let dials = rig.relay.dials();
    let link = dials.iter().find(|dial| dial.path == "/v1/link");
    link.and_then(|dial| dial.account.clone())
        .ok_or_else(|| Failure(format!("no link dialled: {dials:?}")))
}

/// The account's trust log as the page reads it from the relay.
fn log(page: &Page<'_>) -> Result<Option<State>, Failure> {
    let (status, answer) = page.http("GET", "/v1/log", Some(ORIGIN), "")?;
    let body = answer.split("\r\n\r\n").nth(1).unwrap_or_default();
    let read = read_page(body.as_bytes()).filter(|_| status == 200);
    let page = read.ok_or_else(|| Failure(format!("GET /v1/log: {answer}")))?;
    let mut state: Option<State> = None;
    for entry in &page.entries {
        let next =
            State::apply(state.as_ref(), entry).map_err(|error| Failure(error.to_string()))?;
        state = Some(next);
    }
    Ok(state)
}

fn failed(error: impl std::fmt::Display) -> Failure {
    Failure(error.to_string())
}

/// A page of the rig's account that asked to join, was shown its code, and was let in by the
/// code typed on the rig's machine: its id once the log it reads holds it.
/// A page that asked to join, and the machine that listed its request, which sends the `acc`.
struct Asking<'a> {
    page: Page<'a>,
    ws: WebSocket<TcpStream>,
    newcomer: Newcomer,
    key: DeviceKey,
    state: State,
}

/// A page whose request the machine lists, as a person running `devices requests` sees it.
fn asking(rig: &Rig, seed: u8) -> Result<Asking<'_>, Failure> {
    stands(rig, &rig.home, "member")?;
    let page = Page::new(&rig.relay, &account(rig)?, 300, seed);
    let state = log(&page)?.ok_or_else(|| Failure("no log yet".into()))?;
    let (ticket, _) = page
        .ticket(&json!({ "purpose": "enroll" }), ORIGIN)?
        .map_err(failed)?;
    let mut ws = page.open("/v1/enroll", &ticket, ORIGIN)?.map_err(failed)?;
    page.prove(&mut ws)?;
    let key = DeviceKey::from_seed(&page.seed());
    let noise = KeyPair::from_secret(&[seed.wrapping_add(1); 32]);
    let mut rid = [0_u8; 16];
    random(&mut rid).map_err(failed)?;
    let name = Text::new("Ana's browser", Limit::Name).map_err(failed)?;
    let platform = Text::new("browser", Limit::Platform).map_err(failed)?;
    let noise = *noise.public().as_bytes();
    let device = (&noise, name, platform);
    let ephemeral = KeyPair::generate().map_err(failed)?;
    let (newcomer, asked) = Newcomer::start(
        Now::from_millis(0),
        rid,
        &key,
        device,
        state.log(),
        ephemeral,
    );
    let Out::Send(req) = asked else {
        return Err(Failure(format!("the newcomer asked nothing: {asked:?}")));
    };
    ws.send(Message::Text(req.write().into())).map_err(failed)?;
    // The machine accepts once a person looks at its requests, as `devices requests` does.
    let shown = serve::eventually(LINK_WITHIN, || {
        rig.command(&["devices", "requests", "--json"])
            .is_ok_and(|ran| ran.stdout.contains("\"requests\":[{"))
    });
    ensure(shown, || {
        "the machine never listed the page's request".into()
    })?;
    Ok(Asking {
        page,
        ws,
        newcomer,
        key,
        state,
    })
}

fn enrolled(rig: &Rig, seed: u8) -> Result<(Page<'_>, String), Failure> {
    let Asking {
        page,
        mut ws,
        mut newcomer,
        key,
        state,
    } = asking(rig, seed)?;
    let mut outs = Vec::new();
    loop {
        for out in outs.drain(..) {
            match out {
                Out::Send(frame) => ws
                    .send(Message::Text(frame.write().into()))
                    .map_err(failed)?,
                Out::Show(code) => {
                    one_request(rig)?;
                    let typed = code.to_string().replace(' ', "");
                    let approved = rig.command(&["devices", "approve", &typed])?;
                    ran_ok(&approved, "devices approve")?;
                }
                Out::Ended(reason) => {
                    return Err(Failure(format!("the enrolment ended: {reason:?}")));
                }
                Out::Joined | Out::Impostor(_) | Out::Post(_) => {}
            }
        }
        let Some(text) = read_text(&mut ws) else {
            break;
        };
        let heard = frames::read(&text).ok_or_else(|| Failure(format!("not a step: {text}")))?;
        let approver = match (&heard.frame, heard.from) {
            (Frame::Acc { signer, .. }, _) => {
                state.devices().get(signer).map(|device| device.record.sign)
            }
            _ => None,
        };
        outs = newcomer.heard(Now::from_millis(1), &heard.frame, approver.as_ref(), &key);
    }
    let own = KeyId::of(&key.public());
    let mut joined = false;
    let held = serve::eventually(LINK_WITHIN, || {
        let grown = log(&page).ok().flatten();
        joined = grown.is_some_and(|state| newcomer.log_grew(&state).contains(&Out::Joined));
        joined
    });
    ensure(held, || "the log never held the page".into())?;
    Ok((page, own.to_string()))
}

/// The page enrols by the machine's code, then a ticket for the machine carries its stream to
/// the real daemon, which answers its first byte: one it does not know closes `4426 update`.
pub(crate) fn link_web_page_enrolls_and_reaches_the_machine(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let (page, _id) = enrolled(rig, 41)?;
    let machine = device_of(rig, &rig.home)?;
    let reach = json!({ "purpose": "connect", "device": machine });
    let (ticket, _) = page.ticket(&reach, ORIGIN)?.map_err(failed)?;
    let mut ws = page
        .open(&format!("/v1/connect/{machine}"), &ticket, ORIGIN)?
        .map_err(failed)?;
    page.prove(&mut ws)?;
    ws.send(Message::Binary(vec![0x7f].into()))
        .map_err(failed)?;
    let code = closed_with(&mut ws);
    ensure(code == 4426, || {
        format!("the machine closed {code}, not 4426 update")
    })
}

/// A page removed from the log after its ticket and before its proof is refused once it proves
/// its key: membership is read at the proof, not at the ticket.
pub(crate) fn link_web_removed_between_ticket_and_proof(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let (page, id) = enrolled(rig, 43)?;
    let machine = device_of(rig, &rig.home)?;
    let reach = json!({ "purpose": "connect", "device": machine });
    let (ticket, _) = page.ticket(&reach, ORIGIN)?.map_err(failed)?;
    let removed = rig.command(&["devices", "remove", &id])?;
    ran_ok(&removed, "devices remove")?;
    let account = account(rig)?;
    let gone = serve::eventually(LINK_WITHIN, || rig.relay.log_seq(&account) == 3);
    ensure(gone, || "the relay never held the removal".into())?;
    let mut ws = page
        .open(&format!("/v1/connect/{machine}"), &ticket, ORIGIN)?
        .map_err(failed)?;
    page.prove(&mut ws)?;
    let code = closed_with(&mut ws);
    ensure(code == 4403, || {
        format!("closed {code}, not 4403 untrusted")
    })
}

/// A page given an `acc` that never sends its `rev` is told `cancel timeout` after the relay's
/// step wait, and its socket closes `1000`: the one step a page takes without a person.
pub(crate) fn link_web_page_silent_after_acc_is_cancelled(rig: &mut Rig) -> Outcome {
    rig.enrolment_waits(Duration::from_millis(400), Duration::from_secs(60))?;
    rig.linked()?;
    let Asking { mut ws, .. } = asking(rig, 45)?;
    let first = read_text(&mut ws).ok_or_else(|| Failure("no acc came".into()))?;
    ensure(first.starts_with(r#"{"enroll":{"acc""#), || {
        format!("the first step was not an acc: {first}")
    })?;
    let given = Instant::now();
    let then = read_text(&mut ws).ok_or_else(|| Failure("no cancel came".into()))?;
    // The step's wait, not the whole one, ended it.
    ensure(given.elapsed() < Duration::from_secs(10), || {
        format!("cancelled after {:?}", given.elapsed())
    })?;
    ensure(then.contains(r#""reason":"timeout""#), || {
        format!("not a cancel timeout: {then}")
    })?;
    let code = closed_with(&mut ws);
    ensure(code == 1000, || format!("closed {code}, not 1000"))
}

/// A page whose enrolment socket goes with its request listed (a reload) takes the request with
/// it: the machine is told `cancel user` and lists nothing.
pub(crate) fn link_web_page_gone_cancels_its_request(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let Asking { ws, .. } = asking(rig, 47)?;
    drop(ws);
    let mut said = String::new();
    let emptied = serve::eventually(LINK_WITHIN, || {
        let ran = rig.command(&["devices", "requests", "--json"]);
        said = format!("{ran:?}");
        ran.is_ok_and(|ran| ran.stdout.contains("\"requests\":[]"))
    });
    ensure(emptied, || format!("the machine still lists it: {said}"))
}
