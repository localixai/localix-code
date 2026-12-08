//! Flood control as the owner sees it: when Telegram says to wait (429), nothing more is sent
//! to the chat until the wait is over; then the refused message comes first and the rest follow
//! in order, while a status drawn several times meanwhile is sent once, as it stands last.
//! A press is still answered at once.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::expect_used,
    clippy::wildcard_enum_match_arm,
    reason = "test code: a broken script is the test's failure"
)]

#[path = "support/run.rs"]
mod support;

use std::time::Duration;

use localixd_contracts::ids::SessionId;
use localixd_telegram::{AgentEvent, Api, CallId, Effect, Input, Outcome, ToolId, TurnEnd};
use support::{Bot, OWNER, apis, said};

fn s1() -> SessionId {
    SessionId::new("s-1".to_owned())
}

fn agent(bot: &mut Bot, event: AgentEvent) -> Vec<Effect> {
    bot.feed(Input::Agent {
        session: s1(),
        event,
    })
}

fn calls(effects: &[Effect]) -> Vec<(CallId, Api)> {
    effects
        .iter()
        .filter_map(|e| match e {
            Effect::Call { call, api } => Some((*call, api.clone())),
            _ => None,
        })
        .collect()
}

fn flood(seconds: u64) -> Outcome {
    Outcome::Flood {
        retry_after: Duration::from_secs(seconds),
    }
}

#[test]
fn a_refused_answer_waits_out_the_hold_and_then_comes_first_with_the_rest_in_order() {
    let mut bot = Bot::paired();
    bot.start_session("go", "s-1");
    let answer = (0..3)
        .map(|n| format!("Part {n} {}\n\n", "x ".repeat(1500)))
        .collect::<Vec<_>>()
        .concat();
    agent(&mut bot, AgentEvent::Text(answer));
    let out = agent(&mut bot, AgentEvent::TurnEnded(TurnEnd::Ended));
    let (delete, _) = calls(&out)[0].clone();
    let out = bot.done(delete, Outcome::Done);
    let (first, api) = calls(&out)[0].clone();
    assert!(matches!(api, Api::SendMessage { .. }));
    let held = bot.done(first, flood(30));
    assert!(calls(&held).is_empty(), "nothing goes while held");
    let until = bot.now.after(Duration::from_secs(30));
    assert_eq!(bot.channel.next_due(), Some(until));
    bot.wait(Duration::from_secs(10));
    assert!(
        calls(&bot.feed(Input::Due)).is_empty(),
        "not before the hold ends"
    );
    let resumed = bot.due();
    assert_eq!(bot.now, until);
    assert_eq!(
        calls(&resumed),
        [(first, api)],
        "the refused message again, first"
    );
    let rest = bot.settle(resumed);
    let texts = said(&support::effects(&rest));
    let parts: Vec<char> = texts.iter().map(|t| t.chars().nth(5).unwrap()).collect();
    assert_eq!(parts, ['0', '1', '2']);
}

#[test]
fn a_status_drawn_several_times_while_held_is_sent_once_as_it_stands_last() {
    let mut bot = Bot::paired();
    bot.start_session("go", "s-1");
    agent(&mut bot, AgentEvent::Plan(vec![]));
    agent(
        &mut bot,
        AgentEvent::ToolStarted {
            tool: ToolId::new("a"),
            title: "First".to_owned(),
        },
    );
    let first_edit = bot.due();
    let (edit, _) = calls(&first_edit)[0].clone();
    assert_eq!(calls(&bot.done(edit, flood(5))), []);
    for n in 0..4 {
        bot.wait(Duration::from_millis(1100));
        agent(
            &mut bot,
            AgentEvent::ToolStarted {
                tool: ToolId::new(format!("t{n}")),
                title: format!("Step {n}"),
            },
        );
        let out = bot.feed(Input::Due);
        assert!(calls(&out).is_empty(), "held");
    }
    let out = bot.due();
    let sent = calls(&out);
    assert_eq!(sent.len(), 1);
    match &sent[0].1 {
        Api::EditMessage { text, .. } => {
            assert!(text.plain.ends_with("▸ Step 3"), "{}", text.plain);
        }
        other => panic!("{other:?}"),
    }
    let after = bot.done(sent[0].0, Outcome::Done);
    assert!(
        calls(&after).is_empty(),
        "the replaced edits are never sent"
    );
}

#[test]
fn a_press_is_answered_at_once_even_while_the_chat_is_held() {
    let mut bot = Bot::paired();
    bot.start_session("go", "s-1");
    let out = agent(&mut bot, AgentEvent::TurnEnded(TurnEnd::Ended));
    let (call, _) = calls(&out)[0].clone();
    bot.done(call, flood(60));
    let press = bot.press_as(OWNER, bot.last_message(), "v1:o:0");
    assert!(
        apis(&press)
            .iter()
            .any(|api| matches!(api, Api::AnswerCallbackQuery { .. }))
    );
}

#[test]
fn a_longer_hold_is_not_shortened_by_a_shorter_one() {
    let mut bot = Bot::paired();
    bot.start_session("go", "s-1");
    let out = agent(&mut bot, AgentEvent::TurnEnded(TurnEnd::Ended));
    let (call, _) = calls(&out)[0].clone();
    bot.done(call, flood(60));
    let press = bot.press_as(OWNER, bot.last_message(), "v1:o:0");
    let (answer, _) = calls(&press)[0].clone();
    bot.done(answer, flood(2));
    assert_eq!(
        bot.channel.next_due(),
        Some(bot.now.after(Duration::from_secs(60)))
    );
}
