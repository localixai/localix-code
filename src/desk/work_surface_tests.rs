//! Tests of what the Create menu adds to the work session in sight: a terminal and an agent's
//! terminal join it, whichever of its panes the person was in, its chat included.

use std::sync::Arc;

use super::super::super::Call;
use super::super::super::tests::{caller, desk_on};
use crate::browser::Asked;
use crate::layout;
use crate::testing::Scratch;

/// The kind of the chat beside a session: a document kind whose tab is the session's companion.
static CHAT: crate::kind::About = crate::kind::About {
    id: "chat",
    letter: 'c',
    document: true,
    ..crate::kind::testing::ECHO
};

/// The tab pane `key` is in.
fn tab_of(desk: &super::super::super::Desk, key: &str) -> layout::Tab {
    let row = crate::lock(&desk.ledger)[key].0;
    (desk.feed.store())
        .read(|db| {
            let tab = layout::tab_of(db, row)?.unwrap();
            Ok(layout::tab(db, tab)?.unwrap())
        })
        .unwrap()
}

fn keys(desk: &super::super::super::Desk) -> Vec<String> {
    let mut keys: Vec<String> = crate::lock(&desk.ledger).keys().cloned().collect();
    keys.sort();
    keys
}

#[test]
fn a_terminal_and_an_agent_added_from_the_sessions_chat_join_that_session() {
    crate::kind::install(vec![crate::kind::testing::Echo::companion(&CHAT)]);
    let store = Arc::new(crate::store::Store::memory().unwrap());
    let (desk, scratch) = (desk_on(store), Scratch::new());
    let mine = caller(&desk, scratch.path(), None);
    let call = Call {
        person: true,
        ..mine.call()
    };
    let group = crate::projects::key(call.project.id);
    desk.person_does(&call, &group, &Asked::WorkSession)
        .unwrap();
    let session = tab_of(&desk, "t1");
    assert_eq!(
        keys(&desk),
        ["c1", "t1"],
        "a session is a shell and its chat"
    );
    // The person is in the chat, on the session's right, as they are after talking to it.
    let chat = crate::lock(&desk.ledger)["c1"].0;
    desk.show_pane(chat).unwrap();
    desk.person_does(&call, &group, &Asked::WorkAgent("sleep 30"))
        .unwrap();
    desk.person_does(&call, &group, &Asked::Terminal(None))
        .unwrap();
    assert_eq!(keys(&desk), ["c1", "t1", "t2", "t3"]);
    for key in ["t2", "t3"] {
        assert_eq!(
            tab_of(&desk, key).id,
            session.id,
            "{key} joins the session in sight"
        );
    }
    desk.shutdown();
}

#[test]
fn what_is_added_joins_the_session_in_sight_not_the_last_one_made() {
    crate::kind::install(vec![crate::kind::testing::Echo::companion(&CHAT)]);
    let store = Arc::new(crate::store::Store::memory().unwrap());
    let (desk, scratch) = (desk_on(store), Scratch::new());
    let mine = caller(&desk, scratch.path(), None);
    let call = Call {
        person: true,
        ..mine.call()
    };
    let group = crate::projects::key(call.project.id);
    desk.person_does(&call, &group, &Asked::WorkSession)
        .unwrap();
    desk.person_does(&call, &group, &Asked::WorkSession)
        .unwrap();
    assert_eq!(keys(&desk), ["c1", "c2", "t1", "t2"]);
    let (first, second) = (tab_of(&desk, "t1").id, tab_of(&desk, "t2").id);
    assert_ne!(first, second);
    // Back in the first session, by its shell, then by its chat: each addition stays there.
    for (seen, added, asked) in [
        ("t1", "t3", Asked::WorkAgent("sleep 30")),
        ("c1", "t4", Asked::Terminal(None)),
        ("c1", "t5", Asked::WorkAgent("sleep 30")),
    ] {
        let row = crate::lock(&desk.ledger)[seen].0;
        desk.show_pane(row).unwrap();
        desk.person_does(&call, &group, &asked).unwrap();
        assert_eq!(tab_of(&desk, added).id, first, "{added}, added from {seen}");
    }
    assert_eq!(
        tab_of(&desk, "t2").tree.panes().len(),
        2,
        "the second session is as it was"
    );
    desk.shutdown();
}

#[test]
fn a_terminal_an_agent_opens_from_a_work_session_stays_in_it_and_out_of_focus() {
    // An agent's call is answered on a thread of its own, where this thread's kinds are not
    // listed: the session is its shell alone, as it is where no chat kind is installed.
    let store = Arc::new(crate::store::Store::memory().unwrap());
    let (desk, scratch) = (desk_on(store), Scratch::new());
    let mine = caller(&desk, scratch.path(), None);
    let call = Call {
        person: true,
        ..mine.call()
    };
    let group = crate::projects::key(call.project.id);
    desk.person_does(&call, &group, &Asked::WorkSession)
        .unwrap();
    let session = tab_of(&desk, "t1");
    assert!(session.work);
    let agent = Call {
        from: Some("t1"),
        ..mine.call()
    };
    let opened = serde_json::json!({"action": "open", "kind": "terminal", "command": "sleep 30", "yield_ms": 200});
    desk.window(&agent, &opened).unwrap();
    let now = tab_of(&desk, "t2");
    assert_eq!(
        now.id, session.id,
        "the agent's terminal joins the session it was opened from"
    );
    assert_eq!(
        now.focused, session.focused,
        "and leaves the person where they were"
    );
    // A terminal opened from a terminal that is no work session's is a session of its own, as
    // before.
    let plain = serde_json::json!({"action": "open", "kind": "terminal", "command": "sleep 30", "yield_ms": 200});
    let outside = Call {
        from: None,
        ..mine.call()
    };
    desk.window(&outside, &plain).unwrap();
    assert_ne!(tab_of(&desk, "t3").id, session.id);
    desk.shutdown();
}

#[test]
fn a_work_session_keeps_the_name_the_person_gave_it_until_they_take_it_away() {
    let store = Arc::new(crate::store::Store::memory().unwrap());
    let (desk, scratch) = (desk_on(store), Scratch::new());
    let mine = caller(&desk, scratch.path(), None);
    let call = Call {
        person: true,
        ..mine.call()
    };
    let group = crate::projects::key(call.project.id);
    desk.person_does(&call, &group, &Asked::WorkSession)
        .unwrap();
    assert_eq!(tab_of(&desk, "t1").title, None);
    assert!(desk.name_session("t1", "  Release prep ").unwrap());
    assert_eq!(tab_of(&desk, "t1").title.as_deref(), Some("Release prep"));
    assert!(desk.name_session("t1", "").unwrap());
    assert_eq!(
        tab_of(&desk, "t1").title,
        None,
        "no words: by its number again"
    );
    assert!(!desk.name_session("t9", "Gone").unwrap(), "no such pane");
    desk.shutdown();
}

#[test]
fn what_the_person_opens_lands_in_the_session_in_sight_and_never_in_a_tab_of_its_own() {
    // A tab that draws itself and is no document (the Store's kind is one).
    crate::kind::testing::Echo::installed();
    let store = Arc::new(crate::store::Store::memory().unwrap());
    let (desk, scratch, empty) = (desk_on(Arc::clone(&store)), Scratch::new(), Scratch::new());
    let mine = caller(&desk, scratch.path(), None);
    let call = Call {
        person: true,
        ..mine.call()
    };
    let group = crate::projects::key(call.project.id);
    desk.person_does(&call, &group, &Asked::WorkSession)
        .unwrap();
    let session = tab_of(&desk, "t1").id;

    // An agent started from the window, and the tab of a kind: both in the session in sight.
    desk.person_does(&call, &group, &Asked::Agent("sleep 30"))
        .unwrap();
    assert_eq!(tab_of(&desk, "t2").id, session, "the agent's terminal");
    desk.person_does(&call, &group, &Asked::Kind("echo"))
        .unwrap();
    let made = keys(&desk).into_iter().find(|key| key.starts_with('x'));
    assert_eq!(tab_of(&desk, &made.unwrap()).id, session, "the kind's tab");

    // A project with nothing open: an agent started there is a new session of its own.
    let theirs = caller(&desk, empty.path(), None);
    let there = Call {
        person: true,
        ..theirs.call()
    };
    let other = crate::projects::key(there.project.id);
    desk.person_does(&there, &other, &Asked::Agent("sleep 30"))
        .unwrap();
    let started = tab_of(&desk, "t3");
    assert_ne!(started.id, session);
    assert!(started.work);

    // Every tab of the window is a work session: the side lists them alone.
    let tabs = store
        .read(|db| {
            let mut all = vec![];
            for window in layout::windows(db)? {
                for space in layout::workspaces(db, window.id)? {
                    all.extend(layout::tabs(db, space.id)?);
                }
            }
            Ok(all)
        })
        .unwrap();
    assert!(tabs.iter().all(|tab| tab.work), "{tabs:?}");
    desk.shutdown();
}
