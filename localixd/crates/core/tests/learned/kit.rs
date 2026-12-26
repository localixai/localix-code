//! What the learning and spare tests share: a rig that learns in a home, the machine's check,
//! what a harness offers, and how a new chat's picker reads.

use std::collections::BTreeMap;

use localixd_contracts::time::Now;
use localixd_core::{Boot, ConnId, Core, Effect, Ended, HarnessEvent, Input, ReadAnswer, ReadCall};
use serde_json::{Value, json};

use crate::rig::{CWD, Rig};

pub(crate) const HOME: &str = "/home/me";

/// The person's home in the rig, where no spare is made: not the folder harnesses learn in.
pub(crate) const PERSON: &str = "/home/person";

/// A rig with `ids` that learns in [`HOME`], each harness advertising `session.options` when
/// `options` is set.
pub(crate) fn learning(ids: &[&str], options: bool) -> Rig {
    let mut rig = Rig::with_harnesses(ids);
    if options {
        rig.harness_caps = json!({ "session": { "options": {} } });
    }
    rig.core = Core::new(boot(&rig, Some(HOME)));
    rig
}

pub(crate) fn boot(rig: &Rig, learn_in: Option<&str>) -> Boot {
    Boot {
        version: "0.1.0".into(),
        harnesses: rig.harnesses.clone(),
        default_harness: rig.harnesses.first().map(|entry| entry.summary.id.clone()),
        harness_idle_ms: localixd_core::harnesses::IDLE_MS,
        seed: 7,
        wall_ms: 1_700_000_000_000,
        access: localixd_core::access::Settings::default(),
        facts: rig.facts.clone(),
        learn_in: learn_in.map(|folder| localixd_core::Learning {
            folder: folder.to_owned(),
            home: PERSON.to_owned(),
        }),
        limits: BTreeMap::new(),
        rules: BTreeMap::new(),
        listed: Vec::new(),
        leftover: Vec::new(),
        asides: Vec::new(),
    }
}

/// The machine checked (the daemon's start, or a change heard): the check found the harnesses
/// the rig was booted with.
pub(crate) fn check(rig: &mut Rig, input: Input) {
    let effects: Vec<Effect> = rig.core.on(Now::from_millis(rig.now), input).collect();
    let read = effects.into_iter().find_map(|effect| {
        if let Effect::Read(ask, ReadCall::Harnesses { .. }) = effect {
            Some(ask)
        } else {
            None
        }
    });
    let found = ReadAnswer::Harnesses(Ok(rig.harnesses.clone()));
    rig.feed(Input::Read(read.unwrap(), found));
}

pub(crate) fn started(rig: &mut Rig) {
    check(rig, Input::Started { path: Vec::new() });
}

/// What a harness offers: a model select of `models`, and one command.
pub(crate) fn offered(models: &[&str]) -> Value {
    let values: Vec<Value> = (models.iter())
        .map(|model| json!({ "value": model, "name": model.to_uppercase() }))
        .collect();
    json!({
        "configOptions": [{ "type": "select", "configId": "model", "category": "model",
            "name": "Model", "currentValue": models[0], "options": values }],
        "availableCommands": [{ "name": "review", "description": "Review" }],
    })
}

/// The picker's groups a new chat in [`CWD`] is offered: each harness and its model values. A
/// harness that can say is asked for the folder and answers `live`.
pub(crate) fn groups(rig: &mut Rig, me: ConnId, live: &Value) -> Vec<(String, Vec<String>)> {
    let req = rig.request(me, "session/options", json!({ "cwd": CWD }));
    if rig.was_asked("session/options") {
        let asked = rig.take("session/options");
        rig.answer(&asked, live.clone());
    }
    let answer = Rig::answer_to(&rig.drain(me), req).unwrap();
    picked(&answer["configOptions"][0])
}

pub(crate) fn picked(picker: &Value) -> Vec<(String, Vec<String>)> {
    let groups = picker["options"].as_array().unwrap();
    (groups.iter())
        .map(|group| {
            let values = group["options"].as_array().unwrap();
            let values = values
                .iter()
                .map(|value| value["value"].as_str().unwrap().to_owned());
            (
                group["groupId"].as_str().unwrap().to_owned(),
                values.collect(),
            )
        })
        .collect()
}

pub(crate) fn strings(values: &[&str]) -> Vec<String> {
    values.iter().map(|value| (*value).to_owned()).collect()
}

/// How many requests of `method` the harness was sent and not answered.
pub(crate) fn asking(rig: &Rig, method: &str) -> usize {
    rig.asked
        .iter()
        .filter(|asked| asked.method == method)
        .count()
}

/// The process of `harness` ends, as one the daemon stopped does.
pub(crate) fn ended(rig: &mut Rig, harness: &str) {
    let conn = rig
        .spawned
        .iter()
        .find(|(_, name)| name.as_str() == harness);
    let conn = *conn.unwrap().0;
    let ended = Ended {
        code: Some(0),
        signal: None,
        stopped: true,
    };
    rig.feed(Input::Harness(conn, HarnessEvent::Ended(ended)));
}
