//! A request one device of the account declines for itself is left to the others (docs/trust.md,
//! "Enrolment"): the second machine answered as many requests as it does in a while, so it declines the next
//! (`busy`), and the rig's machine, which took none of them, lets that page in by its code.

use crate::members::approved;
use crate::rig::{LINK_WITHIN, Rig, ran_ok};
use crate::web::{Asking, ask, failed, step};
use localixd_conformance::serve;
use localixd_conformance::{Failure, Outcome, ensure};
use localixd_contracts::time::Now;
use localixd_trust::enroll::Out;
use localixd_trust::frames::{self, Frame};
use tokio_tungstenite::tungstenite::Message;

/// How many requests of other devices a machine answers in five minutes (`trust/kept.rs`).
const ANSWERS_MOST: u8 = 8;

/// How many requests the machine in `home` lists; listing them is a person looking, which
/// answers each (`acc`).
fn listed(rig: &Rig, home: &localixd_conformance::Home) -> usize {
    serve::run(rig.binary(), home, &["devices", "requests", "--json"])
        .ok()
        .and_then(|ran| serde_json::from_str::<serde_json::Value>(&ran.stdout).ok())
        .and_then(|listed| listed["requests"].as_array().map(Vec::len))
        .unwrap_or(0)
}

pub(crate) fn link_trust_a_busy_device_leaves_the_request_to_another(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let second = approved(rig)?;
    // The second machine takes as many as it answers: the relay tells the rig's machine each was
    // accepted elsewhere, so the rig's holds none of them.
    let mut held = Vec::new();
    for seed in 0..ANSWERS_MOST {
        held.push(ask(rig, 140 + seed)?);
    }
    let all = serve::eventually(LINK_WITHIN, || {
        listed(rig, &second.home) == usize::from(ANSWERS_MOST)
    });
    ensure(all, || "the second machine never held them all".into())?;
    let Asking {
        mut ws,
        mut newcomer,
        key,
        state,
        ..
    } = ask(rig, 140 + ANSWERS_MOST)?;
    // The rig's machine is shown it and answers; the page shows its code, typed there.
    let shown = serve::eventually(LINK_WITHIN, || listed(rig, &rig.home) == 1);
    ensure(shown, || {
        "the rig's machine never listed the request".into()
    })?;
    loop {
        let text = step(&mut ws).ok_or_else(|| Failure("the page heard no end".into()))?;
        let heard = frames::read(&text).ok_or_else(|| Failure(format!("not a step: {text}")))?;
        let approver = if let Frame::Acc { signer, .. } = &heard.frame {
            state.devices().get(signer).map(|d| d.record.sign)
        } else {
            None
        };
        if matches!(heard.frame, Frame::Done { .. }) {
            break;
        }
        for out in newcomer.heard(Now::from_millis(1), &heard.frame, approver.as_ref(), &key) {
            match out {
                Out::Send(frame) => ws
                    .send(Message::Text(frame.write().into()))
                    .map_err(failed)?,
                Out::Show(code) => {
                    let typed = code.to_string().replace(' ', "");
                    ran_ok(
                        &rig.command(&["devices", "approve", &typed])?,
                        "devices approve",
                    )?;
                }
                Out::Ended(reason) => {
                    return Err(Failure(format!("the request ended: {reason:?}")));
                }
                Out::Joined | Out::Impostor(_) | Out::Post(_) => {}
            }
        }
    }
    drop(held);
    Ok(())
}
