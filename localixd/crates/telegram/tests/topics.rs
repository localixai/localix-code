//! Sessions and topics as the owner sees them: words in the General open a topic named after
//! them and a session that starts with them; words in that topic go to that session; `/new`
//! opens an empty one; a topic the person made gets its own session; `/stop` stops the topic's
//! turn; `/sessions` lists sessions as buttons that open one in a topic. Updates are read from
//! Telegram's JSON, the next poll asking past the last one, an unreadable one passed by.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::expect_used,
    clippy::wildcard_enum_match_arm,
    reason = "test code: a broken script is the test's failure"
)]

#[path = "support/run.rs"]
mod support;

use localixd_contracts::ids::SessionId;
use localixd_telegram::{
    Api, Effect, Input, Note, SessionItem, ThreadId, TurnEnd, UpdateKind, decode,
};
use serde_json::json;
use support::{Bot, OWNER, apis, effects, said, text};

fn session(id: &str) -> SessionId {
    SessionId::new(id.to_owned())
}

#[test]
fn words_in_the_general_open_a_topic_named_after_them_and_a_session_that_starts_with_them() {
    let mut bot = Bot::paired();
    let words = "Fix the flaky login test\nIt fails on CI.";
    let out = bot.write(None, words);
    match apis(&out)[..] {
        [Api::CreateForumTopic { name, .. }] => assert_eq!(name, "Fix the flaky login test"),
        ref other => panic!("{other:?}"),
    }
    let made = effects(&bot.settle(out));
    let (request, thread) = made
        .iter()
        .find_map(|e| match e {
            Effect::NewSession { request, thread } => Some((*request, *thread)),
            _ => None,
        })
        .unwrap();
    let opened = bot.open(request, "s-1");
    let after = effects(&bot.settle(opened));
    assert!(after.contains(&Effect::Topic {
        thread,
        session: session("s-1")
    }));
    assert!(after.contains(&Effect::Prompt {
        session: session("s-1"),
        text: words.to_owned()
    }));
    let status = apis(&after)
        .into_iter()
        .find_map(|api| match api {
            Api::SendMessage {
                thread: t, text, ..
            } => Some((*t, text.plain.clone())),
            _ => None,
        })
        .unwrap();
    assert_eq!(status, (Some(thread), "Working…".to_owned()));
}

#[test]
fn words_in_a_sessions_topic_go_to_that_session() {
    let mut bot = Bot::paired();
    let (thread, _) = bot.start_session("first", "s-1");
    let end = bot.feed(Input::Agent {
        session: session("s-1"),
        event: localixd_telegram::AgentEvent::TurnEnded(TurnEnd::Ended),
    });
    bot.settle(end);
    let out = bot.write(Some(thread.get()), "and now the docs");
    assert_eq!(
        out[0],
        Effect::Prompt {
            session: session("s-1"),
            text: "and now the docs".to_owned()
        }
    );
}

#[test]
fn new_opens_an_empty_session_that_says_where_to_write() {
    let mut bot = Bot::paired();
    let out = bot.write(None, "/new");
    match apis(&out)[..] {
        [Api::CreateForumTopic { name, .. }] => assert_eq!(name, "New session"),
        ref other => panic!("{other:?}"),
    }
    let settled = effects(&bot.settle(out));
    let request = settled
        .iter()
        .find_map(|e| match e {
            Effect::NewSession { request, .. } => Some(*request),
            _ => None,
        })
        .unwrap();
    let answer = bot.open(request, "s-new");
    let opened = effects(&bot.settle(answer));
    assert_eq!(said(&opened), ["A new session. Write here."]);
    assert!(!opened.iter().any(|e| matches!(e, Effect::Prompt { .. })));
}

#[test]
fn a_topic_the_person_made_gets_its_own_session_and_words_written_meanwhile_join_its_prompt() {
    let mut bot = Bot::paired();
    let first = bot.write(Some(42), "one");
    let request = match &first[..] {
        [Effect::NewSession { request, thread }, Effect::Poll { .. }] => {
            assert_eq!(*thread, ThreadId::new(42));
            *request
        }
        other => panic!("{other:?}"),
    };
    let second = bot.write(Some(42), "two");
    assert!(
        !second
            .iter()
            .any(|e| matches!(e, Effect::NewSession { .. }))
    );
    let opened = bot.open(request, "s-9");
    assert!(opened.contains(&Effect::Prompt {
        session: session("s-9"),
        text: "one\n\ntwo".to_owned()
    }));
}

#[test]
fn a_session_that_cannot_start_says_why_in_its_topic() {
    let mut bot = Bot::paired();
    let first = bot.write(Some(42), "go");
    let request = first
        .iter()
        .find_map(|e| match e {
            Effect::NewSession { request, .. } => Some(*request),
            _ => None,
        })
        .unwrap();
    let out = bot.feed(Input::SessionFailed {
        request,
        reason: "no agent is installed".to_owned(),
    });
    assert_eq!(
        said(&out),
        ["Could not start a session: no agent is installed"]
    );
}

#[test]
fn stop_cancels_the_running_turn_of_its_topic_only() {
    let mut bot = Bot::paired();
    let (thread, _) = bot.start_session("work", "s-1");
    let out = bot.write(Some(thread.get()), "/stop");
    assert_eq!(
        out[0],
        Effect::Cancel {
            session: session("s-1")
        }
    );
    let end = bot.feed(Input::Agent {
        session: session("s-1"),
        event: localixd_telegram::AgentEvent::TurnEnded(TurnEnd::Cancelled),
    });
    bot.settle(end);
    let again = bot.write(Some(thread.get()), "/stop");
    let idle = effects(&bot.settle(again));
    assert_eq!(said(&idle), ["Nothing is running here."]);
    let elsewhere = bot.write(None, "/stop@my_bot");
    let general = effects(&bot.settle(elsewhere));
    assert_eq!(said(&general), ["Send /stop in a session's topic."]);
}

#[test]
fn an_agents_own_slash_command_goes_to_the_session_as_words() {
    let mut bot = Bot::paired();
    let (thread, _) = bot.start_session("work", "s-1");
    let out = bot.write(Some(thread.get()), "/compact keep the plan");
    assert_eq!(
        out[0],
        Effect::Prompt {
            session: session("s-1"),
            text: "/compact keep the plan".to_owned()
        }
    );
}

#[test]
fn sessions_lists_buttons_and_one_pressed_opens_in_a_topic_of_its_own() {
    let mut bot = Bot::paired();
    let asked = bot.write(None, "/sessions");
    assert_eq!(asked[0], Effect::ListSessions);
    let list = bot.feed(Input::Sessions(vec![SessionItem {
        session: session("old-1"),
        title: "Refactor the parser".to_owned(),
    }]));
    let data = match apis(&list)[..] {
        [
            Api::SendMessage {
                thread: None,
                keyboard: Some(keyboard),
                ..
            },
        ] => keyboard.rows[0][0].data.clone(),
        ref other => panic!("{other:?}"),
    };
    bot.settle(list);
    let listed = bot.last_message();
    let press = bot.press_as(OWNER, listed, &data);
    let pressed = effects(&bot.settle(press));
    let thread = pressed.iter().find_map(|e| match e {
        Effect::Topic { thread, session: s } if *s == session("old-1") => Some(*thread),
        _ => None,
    });
    assert!(thread.is_some());
    assert!(pressed.contains(&Effect::Open {
        session: session("old-1")
    }));
    assert!(said(&pressed).contains(&"Opened here.".to_owned()));
    let second = bot.press_as(OWNER, listed, &data);
    let again = effects(&bot.settle(second));
    assert!(apis(&again).iter().any(|api| matches!(
        api,
        Api::AnswerCallbackQuery { text: Some(t), .. } if t == "It has its topic already."
    )));
}

#[test]
fn updates_are_read_from_telegrams_json_and_the_next_poll_asks_past_the_last() {
    let message = decode(&text(5, OWNER, OWNER, Some(9), "hi")).unwrap();
    match message.kind {
        UpdateKind::Message(m) => {
            assert_eq!(
                (m.text.as_str(), m.thread, m.private),
                ("hi", Some(ThreadId::new(9)), true)
            );
        }
        other => panic!("{other:?}"),
    }
    let photo = json!({"update_id": 6, "message": {"message_id": 1, "chat": {"id": 1, "type": "private"}, "photo": []}});
    assert_eq!(decode(&photo).unwrap().kind, UpdateKind::Other);
    let mut bot = Bot::paired();
    let out = bot.updates(vec![
        json!({"update_id": 40, "message": {"message_id": "not a number"}}),
        json!({"no": "id"}),
        json!({"update_id": 41, "edited_message": {}}),
    ]);
    assert_eq!(
        out,
        [
            Effect::Note(Note::Undecodable { update: Some(40) }),
            Effect::Note(Note::Undecodable { update: None }),
            Effect::Poll { offset: Some(42) },
        ]
    );
}
