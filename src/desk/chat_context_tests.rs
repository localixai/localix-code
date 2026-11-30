//! Tests of what a session's chat is told, from what its kind hears: the file in sight in its
//! session with what is selected in it, again as the person selects or shows another pane, the
//! sources it can attach (the uncommitted count, the session's terminal), and nothing once its
//! tab closed.

use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};

use super::super::beside::Beside;
use super::super::tests::{caller, desk};
use super::super::{Desk, edit::Work};
use crate::kind::testing::{ECHO, Echo};
use crate::ledger::{self, Kind, Opened};
use crate::testing::Scratch;

/// The kind of the chat beside a session: a document kind whose tab is the session's companion.
static CHAT: crate::kind::About = crate::kind::About {
    id: "chat",
    letter: 'c',
    document: true,
    ..ECHO
};

/// What the chat's kind heard of its editor, newest last.
fn editors(echo: &Echo) -> Vec<Value> {
    (echo.heard().iter())
        .filter_map(|heard| heard.strip_prefix("told editor "))
        .map(|told| serde_json::from_str(told).unwrap())
        .collect()
}

/// What the chat's kind heard of the sources it can attach, newest last.
fn sources(echo: &Echo) -> Vec<Value> {
    (echo.heard().iter())
        .filter_map(|heard| heard.strip_prefix("told sources "))
        .map(|told| serde_json::from_str(told).unwrap())
        .collect()
}

#[test]
fn a_chat_is_told_the_file_in_sight_in_its_session_and_what_is_selected_in_it() {
    let echo = Arc::new(Echo {
        about: Some(&CHAT),
        companion: true,
        ..Echo::default()
    });
    crate::kind::install(vec![Arc::clone(&echo) as Arc<dyn crate::kind::Kind>]);
    let scratch = Scratch::new();
    let file = scratch.file("src/a.rs", "one\ntwo\n");
    let desk = desk();
    let me = caller(&desk, scratch.path(), None);
    let project = me.call().project.id;
    let key = (desk.open_file(&me.call(), &file, None)).unwrap_or_else(|no| panic!("{}", no.why));
    desk.made(&me.call(), &CHAT, &json!({})).unwrap();
    let row = |key: &str| crate::lock(&desk.ledger).get(key).unwrap().0;
    let (file_row, chat_row) = (row(&key), row("c1"));
    let opened = Opened {
        project,
        kind: Kind::Terminal,
        agent: None,
        title: "",
        url: None,
        cwd: None,
        command: None,
    };
    let terminal = (desk.feed.store())
        .write(|tx| ledger::open(tx, &opened, 1))
        .unwrap();
    // A session: its terminal and the file in the centre, the chat on the right.
    desk.feed
        .write(|write| {
            Desk::unplace_pane(write, file_row, 2)?;
            Desk::unplace_pane(write, chat_row, 2)?;
            Desk::place_work(write, terminal, (project, None), (true, true), 2)?;
            let beside = Beside {
                anchor: terminal,
                person: true,
            };
            Desk::place_beside(write, file_row, beside, 2)?;
            Desk::place_beside(write, chat_row, beside, 2).map(drop)
        })
        .unwrap();

    desk.chat_ready("c1");
    let heard = echo.heard();
    assert!(heard.contains(&"told icons".to_string()), "{heard:?}");
    let real = file.canonicalize().unwrap().display().to_string();
    let told = editors(&echo);
    assert_eq!(told.len(), 1, "{heard:?}");
    assert_eq!(told[0]["path"], real);
    assert_eq!(told[0]["name"], "a.rs");
    assert_eq!(told[0]["lines"], Value::Null);
    // What it can attach: nothing uncommitted in a folder Git does not hold, and the session's
    // terminal, by its command where its program set no title.
    let told = echo.until("told sources ", Duration::from_secs(10));
    assert!(told.is_some(), "{:?}", echo.heard());
    let sources = sources(&echo);
    let last = sources.last().unwrap();
    assert_eq!(last["changes"]["count"], 0);
    assert_eq!(last["terminal"], json!({"title": "shell"}));
    assert_eq!(last["commits"], json!([]));

    // The person selects in the file: the chat has it, once, as it is.
    let selection = json!({"t": "selection", "lines": {"start": 1, "end": 2}, "cols": {"start": 1, "end": 3}, "text": "one\ntw"});
    desk.file_work(&key, Work::Posted(selection.to_string()));
    desk.file_work(&key, Work::Posted(selection.to_string()));
    let told = editors(&echo);
    assert_eq!(told.len(), 2, "{:?}", echo.heard());
    assert_eq!(told[1]["lines"], json!({"start": 1, "end": 2}));
    assert_eq!(told[1]["cols"], json!({"start": 1, "end": 3}));
    assert_eq!(told[1]["text"], "one\ntw");

    // The terminal shown in the centre: no file is in sight.
    desk.show_pane(terminal).unwrap();
    assert!(desk.feed.settled(Duration::from_secs(5)));
    assert_eq!(editors(&echo).last(), Some(&Value::Null));
    // The file again, with what is still selected in it.
    desk.show_pane(file_row).unwrap();
    assert!(desk.feed.settled(Duration::from_secs(5)));
    assert_eq!(editors(&echo).last().unwrap()["text"], "one\ntw");

    // Its tab closed, the chat is told nothing more.
    assert!(desk.forget_made("c1"));
    assert!(crate::lock(&desk.chats.0).is_empty());
    let before = echo.heard().len();
    desk.file_work(
        &key,
        Work::Posted(
            json!({"t": "selection", "lines": null, "cols": null, "text": null}).to_string(),
        ),
    );
    assert_eq!(echo.heard().len(), before);
    desk.shutdown();
}
