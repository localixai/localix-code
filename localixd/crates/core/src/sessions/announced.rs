//! What a page of history says first of the subagents it is about. A client knows a subagent's
//! session only once an update announced it (ACP v2 `SubagentUpdate`: the first one "MUST be sent
//! before any live request or notification bearing the child's session ID"), and a page may begin
//! after that one. So a page that holds something of a subagent announced earlier begins with that
//! announcement, and the newest page also with that of every subagent still at work, so that a
//! quiet one is not forgotten. An ended one the page holds nothing of is left out.
//!
//! An announcement is a patch ("omitted fields leave the stored value unchanged"), so the ones
//! before the page are told as the one they add up to, where the first stands; then the last word
//! on the subagent's state, as it came. Both are the book's own notes: nothing is kept beside it.

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::ids::SessionId;
use serde_json::{Value, json};

use super::Sessions;
use super::book::History;
use super::kinds::Kind;
use super::note::Note;
use super::stream::Stream;
use crate::World;

/// A subagent as the notes before a page say it.
struct Known {
    /// Its session.
    id: String,
    /// The session it was announced on: the chat, or another subagent.
    parent: String,
    /// Its first announcement, while nothing more was said of it.
    alone: Option<Note>,
    /// Its announcements added up, the state left out; as the first one came.
    announcement: Value,
    /// Its state as last said, as it came, and whether it was at work by it.
    state: Option<(Note, bool)>,
}

impl Known {
    fn at_work(&self) -> bool {
        self.state.as_ref().is_some_and(|(_, works)| *works)
    }

    /// What is told of it: the announcement, then its state.
    fn told(self) -> Vec<Note> {
        if let Some(note) = self.alone {
            return vec![note];
        }
        let state = self.state.map(|(note, _)| note);
        (std::iter::once(Note::of(&self.announcement)).chain(state)).collect()
    }
}

/// Whether a `StateUpdate` says work goes on: in the foreground, or beside it.
fn works(state: &Value) -> bool {
    let beside = state["background"]
        .as_array()
        .is_some_and(|all| !all.is_empty());
    beside || state["state"].as_str().is_some_and(|said| said != "idle")
}

/// One more announcement added to those before it.
fn patch(announcement: &mut Value, update: &Value) {
    let (Some(held), Some(fields)) = (announcement.as_object_mut(), update.as_object()) else {
        return;
    };
    for (field, value) in fields {
        if field != "_meta" && field != "state" {
            held.insert(field.clone(), value.clone());
        }
    }
}

/// The state an announcement says, as an update that says nothing else: a later one may have
/// changed the rest. None where it says none.
fn state_in(params: &Value) -> Option<(Note, bool)> {
    let state = params["update"].get("state")?;
    let mut alone = params.clone();
    if let Some(fields) = alone["update"].as_object_mut() {
        fields.retain(|field, _| {
            matches!(
                field.as_str(),
                "sessionUpdate" | "sessionId" | "state" | "_meta"
            )
        });
    }
    Some((Note::of(&alone), works(state)))
}

/// Every subagent `notes` announce, in the order they do.
fn known<'a>(notes: impl Iterator<Item = &'a Note>) -> Vec<Known> {
    let mut all: Vec<Known> = Vec::new();
    for note in notes {
        let state = note.kind() == Kind::SubagentState;
        if !state && note.kind() != Kind::Subagent {
            continue;
        }
        let params = note.told().value();
        let (update, of) = (&params["update"], &params["sessionId"]);
        let Some(id) = (if state { of } else { &update["sessionId"] }).as_str() else {
            continue;
        };
        let held = all.iter_mut().find(|one| one.id == id);
        if let Some(one) = held {
            one.alone = None;
            if state {
                one.state = Some((note.clone(), works(update)));
            } else {
                patch(&mut one.announcement["update"], update);
                one.state = state_in(&params).or_else(|| one.state.take());
            }
        } else if !state {
            let mut announcement = params.clone();
            if let Some(fields) = announcement["update"].as_object_mut() {
                fields.shift_remove("state");
            }
            all.push(Known {
                id: id.to_owned(),
                parent: of.as_str().unwrap_or_default().to_owned(),
                alone: Some(Note::of(&params)),
                announcement,
                state: state_in(&params),
            });
        }
    }
    all
}

/// Every session `notes` say something of: the one each is of, and the one it announces.
fn named<'a>(notes: impl Iterator<Item = &'a Note>) -> BTreeSet<String> {
    let mut all = BTreeSet::new();
    for note in notes {
        if note.kind() == Kind::Subagent {
            let update = note.told().value()["update"].take();
            all.extend(update["sessionId"].as_str().map(ToOwned::to_owned));
        }
        all.extend(note.session());
    }
    all
}

impl History {
    /// What a page of the notes from `start` to `end` says first: the subagents announced before
    /// it that it holds something of and, for the `newest` page, those still at work; with each
    /// the one that started it, which comes before it.
    pub(crate) fn announced(&self, start: usize, end: usize, newest: bool) -> Vec<Note> {
        let known = known(self.notes(0, start));
        if known.is_empty() {
            return Vec::new();
        }
        let mut told = named(self.notes(start, end));
        // From the last to the first, as one is announced after the one that started it.
        for one in known.iter().rev() {
            let at_work = newest && one.at_work();
            if at_work || told.contains(&one.id) {
                told.insert(one.id.clone());
                told.insert(one.parent.clone());
            }
        }
        (known.into_iter().filter(|one| told.contains(&one.id)))
            .flat_map(Known::told)
            .collect()
    }
}

/// A subagent's own `state_update` as the session that announced it says it: a `subagent_update`
/// with that `state` ("the same `StateUpdate` snapshot"). Older history gives updates without their
/// session, and a client that does not read `ai.localix/session` would take a bare one for the
/// chat's (D9): its turn ended, or failed. Any other note is told as it is.
fn mirrored(note: Note, parents: &BTreeMap<String, String>, chat: Option<&str>) -> Note {
    if note.kind() != Kind::SubagentState {
        return note;
    }
    let mut params = note.told().value();
    let child = params["sessionId"].take();
    let parent = child.as_str().and_then(|child| parents.get(child));
    let mut state = params["update"].take();
    let meta = state.as_object_mut().and_then(|fields| {
        fields.shift_remove("sessionUpdate");
        fields.shift_remove("_meta")
    });
    params["sessionId"] = parent.map(String::as_str).or(chat).into();
    let mut update =
        json!({ "sessionUpdate": "subagent_update", "sessionId": child, "state": state });
    if let Some(meta) = meta {
        update["_meta"] = meta;
    }
    params["update"] = update;
    Note::of(&params)
}

impl History {
    /// `page`, the notes from `start` to `end`, as `chat`'s older history tells them: what they
    /// need said of their subagents first, and each subagent's state by the one that announced it.
    pub(crate) fn older(
        &self,
        (start, end): (usize, usize),
        page: Vec<Note>,
        chat: Option<&str>,
    ) -> Vec<Note> {
        let mut notes = self.announced(start, end, false);
        notes.extend(page);
        if !notes.iter().any(|note| note.kind() == Kind::SubagentState) {
            return notes;
        }
        let parents = (known(self.notes(0, end)).into_iter())
            .map(|one| (one.id, one.parent))
            .collect();
        (notes.into_iter())
            .map(|note| mirrored(note, &parents, chat))
            .collect()
    }
}

impl Stream {
    /// The subagents at work now, by every note kept.
    fn at_work(&self) -> Vec<String> {
        (known(self.kept_notes()).into_iter())
            .filter(Known::at_work)
            .map(|one| one.id)
            .collect()
    }
}

impl Sessions {
    /// The harness's process ended, and with it each subagent of the session still at work: the
    /// daemon's own word, as for the session's turn (`fail_turn`), since nobody else can say it.
    pub(super) fn fail_subagents(&mut self, world: &mut World, id: &SessionId, message: &str) {
        self.flush(world, id);
        let children = self.streams.get(id).map_or_default(Stream::at_work);
        for child in children {
            let update = json!({ "sessionUpdate": "state_update", "state": "idle", "stopReason": "error", "background": [], "error": { "code": -32603, "message": message } });
            let note = json!({ "sessionId": child, "update": update });
            self.emit(world, id, note, None);
        }
    }
}
