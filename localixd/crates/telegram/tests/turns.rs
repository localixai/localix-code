//! A turn as the owner sees it in its topic: one status message, sent at once and edited at
//! most once a second with the plan and the last tool calls; at the end the status goes and the
//! answer comes as messages of at most 4096 characters, in order, in Telegram's HTML with the
//! plain text beside it.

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
use localixd_telegram::{
    AgentEvent, Api, Effect, Input, MESSAGE_LIMIT, MessageId, Outcome, PlanItem, PlanState,
    ThreadId, ToolId, TurnEnd, split,
};
use support::{Bot, apis, effects, said};

fn s1() -> SessionId {
    SessionId::new("s-1".to_owned())
}

fn agent(bot: &mut Bot, event: AgentEvent) -> Vec<Effect> {
    bot.feed(Input::Agent {
        session: s1(),
        event,
    })
}

fn tool(id: &str, title: &str) -> AgentEvent {
    AgentEvent::ToolStarted {
        tool: ToolId::new(id),
        title: title.to_owned(),
    }
}

/// A paired bot with a running turn in session `s-1`, its status on screen.
fn running() -> (Bot, ThreadId) {
    let mut bot = Bot::paired();
    let (thread, _) = bot.start_session("work", "s-1");
    (bot, thread)
}

fn edits(effects: &[Effect]) -> Vec<String> {
    apis(effects)
        .into_iter()
        .filter_map(|api| match api {
            Api::EditMessage { text, .. } => Some(text.plain.clone()),
            _ => None,
        })
        .collect()
}

#[test]
fn the_status_is_edited_at_most_once_a_second_with_the_plan_and_the_last_tools() {
    let (mut bot, _) = running();
    let shown = bot.now;
    let mut seen = Vec::new();
    seen.extend(agent(
        &mut bot,
        AgentEvent::Plan(vec![
            PlanItem {
                text: "Read the test".to_owned(),
                state: PlanState::Done,
            },
            PlanItem {
                text: "Fix it".to_owned(),
                state: PlanState::Active,
            },
        ]),
    ));
    for n in 0..7 {
        seen.extend(agent(
            &mut bot,
            tool(&format!("t{n}"), &format!("Run step {n}")),
        ));
    }
    seen.extend(agent(
        &mut bot,
        AgentEvent::ToolEnded {
            tool: ToolId::new("t6"),
            failed: true,
        },
    ));
    assert!(edits(&seen).is_empty(), "nothing before the second is up");
    assert_eq!(
        bot.channel.next_due(),
        Some(shown.after(Duration::from_secs(1)))
    );
    let out = bot.due();
    let drawn = edits(&out);
    assert_eq!(drawn.len(), 1);
    assert_eq!(
        drawn[0],
        "Working…\n✓ Read the test\n▸ Fix it\n▸ Run step 2\n▸ Run step 3\n▸ Run step 4\n▸ Run step 5\n✗ Run step 6"
    );
    bot.settle(out);
    assert_eq!(bot.channel.next_due(), None, "nothing new, nothing to draw");
    agent(&mut bot, AgentEvent::Text("Hello".to_owned()));
    let next = bot.channel.next_due().unwrap();
    assert_eq!(next, bot.now.after(Duration::from_secs(1)));
    assert_eq!(
        edits(&bot.due()),
        [
            "Writing the answer…\n✓ Read the test\n▸ Fix it\n▸ Run step 2\n▸ Run step 3\n▸ Run step 4\n▸ Run step 5\n✗ Run step 6"
        ]
    );
}

#[test]
fn at_the_end_the_status_goes_and_the_answer_comes_in_html_with_its_plain_text() {
    let (mut bot, thread) = running();
    let status = bot.last_message();
    agent(
        &mut bot,
        AgentEvent::Text("Fixed **two** things".to_owned()),
    );
    agent(&mut bot, AgentEvent::Text(" in `a<b`.".to_owned()));
    let out = agent(&mut bot, AgentEvent::TurnEnded(TurnEnd::Ended));
    let settled = effects(&bot.settle(out));
    let calls = apis(&settled);
    assert!(matches!(calls[0], Api::DeleteMessage { message, .. } if *message == status));
    match calls[1] {
        Api::SendMessage {
            thread: t, text, ..
        } => {
            assert_eq!(*t, Some(thread));
            assert_eq!(text.html, "Fixed <b>two</b> things in <code>a&lt;b</code>.");
            assert_eq!(text.plain, "Fixed **two** things in `a<b`.");
        }
        other => panic!("{other:?}"),
    }
    assert_eq!(calls.len(), 2);
    assert_eq!(bot.channel.next_due(), None);
}

#[test]
fn a_long_answer_comes_as_messages_in_order_each_within_the_limit() {
    let (mut bot, _) = running();
    let paragraph = "word ".repeat(300);
    let answer = (0..12)
        .map(|n| format!("Part {n}. {paragraph}\n\n"))
        .collect::<Vec<_>>()
        .concat();
    agent(&mut bot, AgentEvent::Text(answer));
    let out = agent(&mut bot, AgentEvent::TurnEnded(TurnEnd::Ended));
    let messages = said(&effects(&bot.settle(out)));
    assert!(messages.len() >= 5, "{}", messages.len());
    assert!(messages.iter().all(|m| split::units(m) <= MESSAGE_LIMIT));
    let parts: Vec<usize> = messages
        .iter()
        .flat_map(|m| m.split("Part ").skip(1))
        .map(|rest| rest.split('.').next().unwrap().parse().unwrap())
        .collect();
    assert_eq!(parts, (0..12).collect::<Vec<_>>());
    assert!(
        messages.iter().all(|m| m.starts_with("Part ")),
        "cut between paragraphs"
    );
}

#[test]
fn a_stopped_or_failed_turn_says_so_and_an_empty_one_says_done() {
    let cases = [
        (TurnEnd::Ended, "Done."),
        (TurnEnd::Cancelled, "_Stopped._"),
        (
            TurnEnd::Failed("the agent exited".to_owned()),
            "The turn failed: the agent exited",
        ),
    ];
    for (end, words) in cases {
        let (mut bot, _) = running();
        let out = agent(&mut bot, AgentEvent::TurnEnded(end));
        assert_eq!(said(&effects(&bot.settle(out))), [words]);
    }
}

#[test]
fn a_turn_that_ends_before_its_status_is_on_screen_still_removes_it() {
    let mut bot = Bot::paired();
    let (thread, _) = bot.start_session("work", "s-1");
    let end = agent(&mut bot, AgentEvent::TurnEnded(TurnEnd::Ended));
    bot.settle(end);
    let next = bot.write(Some(thread.get()), "again");
    let status_call = next
        .iter()
        .find_map(|e| match e {
            Effect::Call {
                call,
                api: Api::SendMessage { .. },
            } => Some(*call),
            _ => None,
        })
        .unwrap();
    let ended = agent(&mut bot, AgentEvent::TurnEnded(TurnEnd::Ended));
    assert!(apis(&ended).is_empty(), "the status is still out");
    let out = bot.done(status_call, Outcome::Sent(MessageId::new(777)));
    let settled = effects(&bot.settle(out));
    let calls = apis(&settled);
    assert!(
        calls
            .iter()
            .any(|api| matches!(api, Api::DeleteMessage { message, .. } if message.get() == 777))
    );
    assert_eq!(said(&settled), ["Done."]);
}

#[test]
fn a_turn_started_elsewhere_is_drawn_in_its_topic_and_a_session_with_no_topic_is_not() {
    let (mut bot, thread) = running();
    let end = agent(&mut bot, AgentEvent::TurnEnded(TurnEnd::Ended));
    bot.settle(end);
    let out = agent(&mut bot, tool("t1", "Read src/main.rs"));
    match apis(&out)[..] {
        [
            Api::SendMessage {
                thread: t, text, ..
            },
        ] => {
            assert_eq!(*t, Some(thread));
            assert_eq!(text.plain, "Working…\n▸ Read src/main.rs");
        }
        ref other => panic!("{other:?}"),
    }
    let elsewhere = bot.feed(Input::Agent {
        session: SessionId::new("desk-only".to_owned()),
        event: tool("t1", "x"),
    });
    assert_eq!(elsewhere, []);
}

#[test]
fn a_code_block_stays_whole_in_one_message_with_its_language() {
    let (mut bot, _) = running();
    let code = (0..60)
        .map(|n| format!("let x{n} = {n};\n"))
        .collect::<Vec<_>>()
        .concat();
    let text = format!(
        "{}\n\n```rust\n{code}```\n\nThat is all.",
        "intro ".repeat(600)
    );
    agent(&mut bot, AgentEvent::Text(text));
    let out = agent(&mut bot, AgentEvent::TurnEnded(TurnEnd::Ended));
    let settled = effects(&bot.settle(out));
    let htmls: Vec<String> = apis(&settled)
        .into_iter()
        .filter_map(|api| match api {
            Api::SendMessage { text, .. } => Some(text.html.clone()),
            _ => None,
        })
        .collect();
    let holding: Vec<&String> = htmls.iter().filter(|h| h.contains("let x0 ")).collect();
    assert_eq!(holding.len(), 1);
    assert!(holding[0].contains("<pre><code class=\"language-rust\">let x0 = 0;"));
    assert!(
        holding[0].contains("let x59 = 59;\n</code></pre>")
            || holding[0].contains("let x59 = 59;</code></pre>")
    );
}
