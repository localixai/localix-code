//! The channel against what must hold whatever happens (V1): any order of the owner's and a
//! stranger's messages and presses, the agent's events, Telegram's answers (sent, a topic, a
//! 429, a failure) and the clock. Nothing a stranger writes or presses reaches a session, a
//! request is answered at most once, at most one chat call is out at a time, every message fits
//! in one, and after a due moment nothing is still due. Seeded, so a failure repeats.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::wildcard_enum_match_arm,
    clippy::needless_pass_by_value,
    clippy::unwrap_in_result,
    reason = "test code: a failed property is the test's failure"
)]

#[path = "support/run.rs"]
mod support;

use std::collections::BTreeSet;
use std::time::Duration;

use localixd_contracts::ids::SessionId;
use localixd_telegram::{
    AgentEvent, Api, CallId, Effect, Input, MESSAGE_LIMIT, MessageId, OptionId, OptionKind,
    Outcome, Permission, PermissionOption, RequestId, ThreadId, ToolId, TurnEnd, split::units,
};
use proptest::prelude::*;
use proptest::test_runner::{Config, RngSeed};
use support::{Bot, OWNER, STRANGER, press, text};

const SEED: u64 = 20_261_208;

#[derive(Debug, Clone)]
enum Op {
    OwnerWrites(Option<u8>, u8),
    StrangerWrites(u8),
    Presses { owner: bool, button: u8 },
    Agent(u8, u8),
    Answer(u8),
    Opened,
    Advance(u16),
    Due,
}

fn op() -> impl Strategy<Value = Op> {
    prop_oneof![
        (prop::option::of(0_u8..4), 0_u8..4).prop_map(|(t, w)| Op::OwnerWrites(t, w)),
        (0_u8..4).prop_map(Op::StrangerWrites),
        (any::<bool>(), any::<u8>()).prop_map(|(owner, button)| Op::Presses { owner, button }),
        (0_u8..3, 0_u8..7).prop_map(|(s, e)| Op::Agent(s, e)),
        (0_u8..6).prop_map(Op::Answer),
        Just(Op::Opened),
        (1_u16..3000).prop_map(Op::Advance),
        Just(Op::Due),
    ]
}

const WORDS: [&str; 4] = ["/new", "/stop", "/sessions", "fix it"];

/// The agent's event of kind `n`; a permission request's id is new each time, as ACP's are.
fn event(n: u8, session: &str, step: u64) -> AgentEvent {
    match n {
        0 => AgentEvent::Text("Some **answer** text. ".repeat(40)),
        1 => AgentEvent::ToolStarted {
            tool: ToolId::new("t"),
            title: "Read".to_owned(),
        },
        2 => AgentEvent::ToolEnded {
            tool: ToolId::new("t"),
            failed: false,
        },
        3 => AgentEvent::Plan(vec![]),
        4 => AgentEvent::Permission(Permission {
            request: RequestId::new(format!("{session}-r{step}")),
            title: "Run".to_owned(),
            options: vec![
                PermissionOption {
                    id: OptionId::new("y"),
                    name: "Allow".to_owned(),
                    kind: OptionKind::AllowOnce,
                },
                PermissionOption {
                    id: OptionId::new("n"),
                    name: "Reject".to_owned(),
                    kind: OptionKind::RejectOnce,
                },
            ],
        }),
        5 => AgentEvent::TurnEnded(TurnEnd::Ended),
        _ => AgentEvent::TurnEnded(TurnEnd::Cancelled),
    }
}

/// The run's record of what went out and is still out.
#[derive(Default)]
struct Seen {
    out: Vec<(CallId, Api)>,
    buttons: Vec<String>,
    requests: Vec<localixd_telegram::NewRequest>,
    sessions: Vec<String>,
    answered: BTreeSet<RequestId>,
}

fn check(effects: Vec<Effect>, seen: &mut Seen, stranger: bool) -> Result<(), TestCaseError> {
    for effect in effects {
        match effect {
            Effect::Call { call, api } => {
                match &api {
                    Api::SendMessage { text, keyboard, .. }
                    | Api::EditMessage { text, keyboard, .. } => {
                        prop_assert!(
                            units(&text.plain) <= MESSAGE_LIMIT && !text.plain.trim().is_empty()
                        );
                        for row in keyboard.iter().flat_map(|k| &k.rows) {
                            seen.buttons.extend(row.iter().map(|b| b.data.clone()));
                        }
                    }
                    _ => {}
                }
                if !matches!(api, Api::AnswerCallbackQuery { .. }) {
                    prop_assert!(
                        seen.out.is_empty(),
                        "two chat calls out: {:?} and {api:?}",
                        seen.out
                    );
                    seen.out.push((call, api));
                }
            }
            Effect::Prompt { .. }
            | Effect::Cancel { .. }
            | Effect::ListSessions
            | Effect::Open { .. }
            | Effect::NewSession { .. }
            | Effect::Answer { .. }
                if stranger =>
            {
                return Err(TestCaseError::fail(format!(
                    "a stranger reached a session: {effect:?}"
                )));
            }
            Effect::Answer { request, .. } => {
                prop_assert!(seen.answered.insert(request), "answered twice");
            }
            Effect::NewSession { request, .. } => seen.requests.push(request),
            Effect::Topic { session, .. } => seen.sessions.push(session.as_str().to_owned()),
            _ => {}
        }
    }
    Ok(())
}

/// Telegram's answer of kind `kind` to `api`, as the `n`th step gives it.
fn outcome(kind: u8, api: &Api, n: u64) -> Outcome {
    match (kind, api) {
        (0, Api::CreateForumTopic { .. }) => {
            Outcome::Topic(ThreadId::new(71 + i64::try_from(n % 4).unwrap()))
        }
        (0 | 1, Api::SendMessage { .. }) => {
            Outcome::Sent(MessageId::new(9_000 + i64::try_from(n).unwrap()))
        }
        (2, _) => Outcome::Flood {
            retry_after: Duration::from_secs(u64::from(kind) + 1),
        },
        (3, _) => Outcome::Failed("Bad Request".to_owned()),
        _ => Outcome::Done,
    }
}

fn step(bot: &mut Bot, seen: &mut Seen, op: Op, n: u64) -> Result<(), TestCaseError> {
    let (effects, stranger) = match op {
        Op::OwnerWrites(thread, words) => {
            let thread = thread.map(|t| i64::from(t) + 71);
            (bot.write(thread, WORDS[usize::from(words)]), false)
        }
        Op::StrangerWrites(words) => {
            bot.update += 1;
            let update = text(
                bot.update,
                STRANGER,
                STRANGER,
                None,
                WORDS[usize::from(words)],
            );
            (bot.updates(vec![update]), true)
        }
        Op::Presses { owner, button } => {
            let data = seen
                .buttons
                .get(usize::from(button) % seen.buttons.len().max(1))
                .cloned();
            let data = data.unwrap_or_else(|| "v1:p:0:0".to_owned());
            bot.update += 1;
            let user = if owner { OWNER } else { STRANGER };
            (
                bot.updates(vec![press(bot.update, user, OWNER, 9_001, &data)]),
                !owner,
            )
        }
        Op::Agent(session, kind) => {
            let session = seen
                .sessions
                .get(usize::from(session))
                .cloned()
                .unwrap_or_else(|| "none".to_owned());
            let event = event(kind, &session, n);
            (
                bot.feed(Input::Agent {
                    session: SessionId::new(session),
                    event,
                }),
                false,
            )
        }
        Op::Answer(kind) => {
            let Some((call, api)) = seen.out.pop() else {
                return Ok(());
            };
            let outcome = outcome(kind, &api, n);
            (bot.done(call, outcome), false)
        }
        Op::Opened => {
            let Some(request) = seen.requests.pop() else {
                return Ok(());
            };
            (bot.open(request, &format!("s{n}")), false)
        }
        Op::Advance(ms) => {
            bot.wait(Duration::from_millis(u64::from(ms)));
            return Ok(());
        }
        Op::Due => {
            let out = bot.feed(Input::Due);
            let next = bot.channel.next_due();
            prop_assert!(
                next.is_none_or(|at| at > bot.now),
                "still due after Due: {next:?}"
            );
            (out, false)
        }
    };
    check(effects, seen, stranger)
}

proptest! {
    #![proptest_config(Config {
        cases: 256,
        rng_seed: RngSeed::Fixed(SEED),
        failure_persistence: None,
        ..Config::default()
    })]

    #[test]
    fn whatever_happens_strangers_reach_nothing_and_the_chat_gets_one_call_at_a_time(
        ops in prop::collection::vec(op(), 1..120),
    ) {
        let mut bot = Bot::paired();
        let mut seen = Seen::default();
        for (n, op) in ops.into_iter().enumerate() {
            step(&mut bot, &mut seen, op, u64::try_from(n).unwrap())?;
        }
    }
}
