//! A permission request as the owner sees it: a message in the session's topic with a button
//! per option the agent offers, the allowing ones above the refusing ones. The owner's press
//! answers the agent once and the message says what was chosen; a stranger's press, a second
//! press, a button from an old run or a turn that ended first reach nothing.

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
    AgentEvent, Api, EXPIRED, Effect, Input, Keyboard, MessageId, OptionId, OptionKind, PRIVATE,
    Permission, PermissionOption, RequestId, TurnEnd,
};
use support::{Bot, OWNER, STRANGER, apis, effects};

fn s1() -> SessionId {
    SessionId::new("s-1".to_owned())
}

fn option(id: &str, name: &str, kind: OptionKind) -> PermissionOption {
    PermissionOption {
        id: OptionId::new(id),
        name: name.to_owned(),
        kind,
    }
}

/// A running turn that asks to run `npm test`; the request's message is on screen.
fn asked() -> (Bot, Keyboard) {
    let mut bot = Bot::paired();
    bot.start_session("test it", "s-1");
    let out = bot.feed(Input::Agent {
        session: s1(),
        event: AgentEvent::Permission(Permission {
            request: RequestId::new("7"),
            title: "Run npm test".to_owned(),
            options: vec![
                option("once", "Allow", OptionKind::AllowOnce),
                option("always", "Always allow", OptionKind::AllowAlways),
                option("no", "Reject", OptionKind::RejectOnce),
            ],
        }),
    });
    let keyboard = match apis(&out)[..] {
        [
            Api::SendMessage {
                text,
                keyboard: Some(keyboard),
                ..
            },
        ] => {
            assert_eq!(text.plain, "Permission\nRun npm test");
            assert_eq!(text.html, "<b>Permission</b>\nRun npm test");
            keyboard.clone()
        }
        ref other => panic!("{other:?}"),
    };
    bot.settle(out);
    (bot, keyboard)
}

fn answers(effects: &[Effect]) -> Vec<Option<String>> {
    apis(effects)
        .into_iter()
        .filter_map(|api| match api {
            Api::AnswerCallbackQuery { text, .. } => Some(text.clone()),
            _ => None,
        })
        .collect()
}

#[test]
fn the_options_become_buttons_allowing_ones_above_refusing_ones() {
    let (_, keyboard) = asked();
    let words: Vec<Vec<&str>> = keyboard
        .rows
        .iter()
        .map(|row| row.iter().map(|b| b.text.as_str()).collect())
        .collect();
    assert_eq!(words, [vec!["Allow", "Always allow"], vec!["Reject"]]);
    for button in keyboard.rows.iter().flatten() {
        assert!(button.data.starts_with("v1:p:"));
        assert!(button.data.len() <= 64);
    }
}

#[test]
fn the_owners_press_answers_the_agent_once_and_the_message_says_what_was_chosen() {
    let (mut bot, keyboard) = asked();
    let message = bot.last_message();
    let press = bot.press_as(OWNER, message, &keyboard.rows[0][1].data);
    assert_eq!(
        press[0],
        Effect::Answer {
            session: s1(),
            request: RequestId::new("7"),
            option: OptionId::new("always"),
        }
    );
    assert_eq!(answers(&press), [None]);
    let settled = effects(&bot.settle(press));
    let edited = apis(&settled).into_iter().find_map(|api| match api {
        Api::EditMessage {
            message: m,
            text,
            keyboard: None,
            ..
        } if *m == message => Some(text.plain.clone()),
        _ => None,
    });
    assert_eq!(
        edited.as_deref(),
        Some("Permission\nRun npm test\nChosen: Always allow")
    );
    let second = bot.press_as(OWNER, message, &keyboard.rows[1][0].data);
    assert!(!second.iter().any(|e| matches!(e, Effect::Answer { .. })));
    assert_eq!(
        answers(&second),
        [None],
        "a second press only stops the spinner"
    );
    assert_eq!(apis(&second).len(), 1);
}

#[test]
fn a_strangers_press_is_refused_and_reaches_nothing() {
    let (mut bot, keyboard) = asked();
    let message = bot.last_message();
    let out = bot.press_as(STRANGER, message, &keyboard.rows[0][0].data);
    assert!(!out.iter().any(|e| matches!(e, Effect::Answer { .. })));
    assert_eq!(answers(&out), [Some(PRIVATE.to_owned())]);
    let owner = bot.press_as(OWNER, message, &keyboard.rows[0][0].data);
    assert!(
        owner.iter().any(|e| matches!(e, Effect::Answer { .. })),
        "still open for the owner"
    );
}

#[test]
fn a_button_from_an_old_run_or_another_bot_has_expired() {
    let mut bot = Bot::paired();
    for data in ["v1:p:ff:0", "v2:p:1:0", "tga1:x", "v1:o:zz"] {
        let out = bot.press_as(OWNER, MessageId::new(5), data);
        assert_eq!(answers(&out), [Some(EXPIRED.to_owned())], "{data}");
        assert!(
            !out.iter()
                .any(|e| matches!(e, Effect::Answer { .. } | Effect::Open { .. }))
        );
    }
}

#[test]
fn a_request_left_open_when_the_turn_ends_says_it_is_no_longer_asked() {
    let (mut bot, keyboard) = asked();
    let message = bot.last_message();
    let end = bot.feed(Input::Agent {
        session: s1(),
        event: AgentEvent::TurnEnded(TurnEnd::Cancelled),
    });
    let settled = effects(&bot.settle(end));
    let closed = apis(&settled).into_iter().any(|api| {
        matches!(
            api,
            Api::EditMessage { message: m, text, keyboard: None, .. }
                if *m == message && text.plain.ends_with("No longer asked.")
        )
    });
    assert!(closed);
    let late = bot.press_as(OWNER, message, &keyboard.rows[0][0].data);
    assert!(!late.iter().any(|e| matches!(e, Effect::Answer { .. })));
}
