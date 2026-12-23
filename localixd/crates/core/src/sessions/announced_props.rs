//! `announced.rs` against a model: a client that reads one page, whatever turns it holds, never
//! meets a subagent it was not told of, and ends with each one it knows as a client that read the
//! whole history has it; the newest page leaves out no subagent at work.

use std::collections::BTreeMap;

use proptest::prelude::*;
use serde_json::{Value, json};

use super::note::Note;
use super::stream::Stream;
use super::streams::STREAM_LIMITS;
use crate::numbered::epoch_of;
use localixd_contracts::ids::SessionId;

const CHAT: &str = "chat";

/// What a turn holds of the subagents, each by its number.
#[derive(Debug, Clone)]
enum Said {
    Announced(u8, Option<u8>, Option<bool>),
    State(u8, bool),
    Step(u8),
    Turn,
}

fn said() -> impl Strategy<Value = Said> {
    let child = 0..4_u8;
    prop_oneof![
        3 => (child.clone(), any::<Option<u8>>(), any::<Option<bool>>())
            .prop_map(|(child, title, works)| Said::Announced(child, title, works)),
        3 => (child.clone(), any::<bool>()).prop_map(|(child, works)| Said::State(child, works)),
        3 => child.prop_map(Said::Step),
        2 => Just(Said::Turn),
    ]
}

fn word(works: bool) -> &'static str {
    if works { "running" } else { "idle" }
}

fn note(said: &Said) -> Value {
    match said {
        Said::Announced(child, title, works) => {
            let mut update =
                json!({ "sessionUpdate": "subagent_update", "sessionId": format!("c{child}") });
            if let Some(title) = title {
                update["title"] = title.to_string().into();
            }
            if let Some(works) = works {
                update["state"] = json!({ "state": word(*works) });
            }
            json!({ "sessionId": CHAT, "update": update })
        }
        Said::State(child, works) => {
            json!({ "sessionId": format!("c{child}"), "update": { "sessionUpdate": "state_update", "state": word(*works) } })
        }
        Said::Step(child) => {
            json!({ "sessionId": format!("c{child}"), "update": { "sessionUpdate": "tool_call_update", "toolCallId": "t" } })
        }
        Said::Turn => {
            json!({ "sessionId": CHAT, "update": { "sessionUpdate": "user_message", "messageId": "u" } })
        }
    }
}

/// The subagents a client knows, each with its title and its state.
type Known = BTreeMap<String, (Value, Value)>;

/// One update read; false for a subagent's no update announced.
fn read(known: &mut Known, note: &Value) -> bool {
    let (of, update) = (note["sessionId"].as_str().unwrap(), &note["update"]);
    if update["sessionUpdate"] == "subagent_update" {
        let id = update["sessionId"].as_str().unwrap().to_owned();
        let one = known.entry(id).or_default();
        if let Some(title) = update.get("title") {
            one.0 = title.clone();
        }
        if let Some(state) = update.get("state") {
            one.1 = state["state"].clone();
        }
        return true;
    }
    if of == CHAT {
        return true;
    }
    let Some(one) = known.get_mut(of) else {
        return false;
    };
    if update["sessionUpdate"] == "state_update" {
        one.1 = update["state"].clone();
    }
    true
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 512, ..ProptestConfig::default() })]

    #[test]
    fn a_page_tells_of_every_subagent_it_is_about_as_the_whole_history_has_it(
        all in prop::collection::vec(said(), 1..40),
        from in any::<prop::sample::Index>(),
    ) {
        let id = SessionId::new(CHAT.to_owned());
        let mut stream = Stream::new(epoch_of(5, 6), STREAM_LIMITS, true).of(&id);
        let mut whole = Known::new();
        for said in &all {
            let update = note(said);
            // A harness says nothing of a subagent it did not announce.
            if read(&mut whole, &update) {
                stream.push(update, 0);
            }
        }
        stream.fold();
        let history = &stream.book().unwrap().history;
        let end = history.len();
        let start = from.index(end + 1);
        for newest in [true, false] {
            let announced = history.announced(start, end, newest);
            let page = announced.iter().chain(history.notes(start, end)).map(Note::told);
            let mut here = Known::new();
            for note in page {
                let note = note.value();
                prop_assert!(read(&mut here, &note), "not announced: {note}");
            }
            for (child, said) in &here {
                prop_assert_eq!(whole.get(child), Some(said));
            }
            if newest {
                for (child, said) in &whole {
                    prop_assert!(said.1 != "running" || here.contains_key(child));
                }
            }
        }
    }
}
