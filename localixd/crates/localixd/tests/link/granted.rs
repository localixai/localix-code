//! A role given with an approval holds before the approval answers (docs/trust.md, B5, B7): the
//! grants are read again once the role is written, so what is read after the answer is read
//! under them. A work cursor taken at once is still good when those grants are told again: the
//! grants did not change after it, so nothing a client holds is lost (`work/since`, S1).

use crate::members::{self, Machine, asked, caught_up, joined};
use crate::rig::{Rig, ran_ok};
use localixd_conformance::{Failure, Outcome, ensure};
use serde_json::{Value, json};

fn result(answer: &Value) -> Result<Value, Failure> {
    answer
        .get("result")
        .cloned()
        .ok_or_else(|| Failure(format!("refused: {answer}")))
}

pub(crate) fn link_trust_a_role_given_with_the_approval_holds_before_its_answer(
    rig: &mut Rig,
) -> Outcome {
    rig.linked()?;
    let mut local = members::client(rig)?;
    let root = rig.home.work().join("app");
    std::fs::create_dir_all(&root).map_err(|error| Failure(format!("app: {error}")))?;
    let root = root.display().to_string();
    let made = json!({ "operationId": "g-1", "root": root, "title": "Review" });
    result(&local.request("_ai.localix/work/create", &made)?)?;

    let other = Machine::started(rig)?;
    let (login, code) = asked(rig, &other)?;
    let approved = rig.command(&["devices", "approve", &code, "--profile", "owner"])?;
    ran_ok(&approved, "devices approve --profile owner")?;
    let listed = result(&local.request("_ai.localix/work/list", &json!({ "root": root }))?)?;
    joined(login)?;
    caught_up(rig, &other)?;

    // The same role again: the grants are told anew before the answer (B7), and they are the
    // grants the approval's answer was already read under.
    let device = other.device(rig)?;
    let set = rig.command(&["devices", "set", &device, "--profile", "owner"])?;
    ran_ok(&set, "devices set")?;
    let asked = json!({ "cursor": listed["cursor"] });
    let since = result(&local.request("_ai.localix/work/since", &asked)?)?;
    ensure(
        since.get("reset").is_none() && since["work"] == json!([]),
        || format!("the cursor taken after the approval was lost: {since}"),
    )
}
