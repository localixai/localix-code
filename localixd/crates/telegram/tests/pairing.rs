//! Pairing, as the owner and a stranger see it: the owner opens the link (`/start <code>`) and
//! the bot is theirs, with its menu; a wrong code, a late one, a group or a second person does
//! nothing; once paired, strangers are told once that the bot is private and reach nothing.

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

use localixd_contracts::time::Now;
use localixd_telegram::{
    Api, Channel, ChatId, Effect, Input, Note, PRIVATE, Paired, PairingCode, PairingState,
    Settings, UserId,
};
use support::{Bot, CODE, OWNER, STRANGER, apis, effects, said, text};

fn waiting() -> Bot {
    let mut bot = Bot::new();
    let code = PairingCode::try_from(CODE.to_owned()).unwrap();
    let out = bot.feed(Input::Pair(code));
    assert_eq!(
        out,
        [
            Effect::State(PairingState::Waiting {
                until: bot.now.after(Duration::from_secs(600))
            }),
            Effect::Poll { offset: None },
        ]
    );
    bot
}

fn owner() -> PairingState {
    PairingState::Paired {
        user: UserId::new(OWNER),
        chat: ChatId::new(OWNER),
    }
}

#[test]
fn an_unpaired_bot_does_not_poll() {
    let mut bot = Bot::new();
    let mut out = Vec::new();
    bot.channel.start(&mut out);
    assert_eq!(out, []);
    assert_eq!(bot.channel.next_due(), None);
}

#[test]
fn the_owner_opening_the_link_pairs_the_bot_and_sets_its_menu() {
    let mut bot = waiting();
    bot.wait(Duration::from_secs(60));
    let out = bot.updates(vec![text(7, OWNER, OWNER, None, &format!("/start {CODE}"))]);
    assert_eq!(out[0], Effect::State(owner()));
    assert!(matches!(apis(&out)[..], [Api::SetMyCommands { .. }]));
    assert!(out.contains(&Effect::Poll { offset: Some(8) }));
    let settled = effects(&bot.settle(out));
    assert_eq!(said(&settled).len(), 1, "one greeting");
    assert!(said(&settled)[0].starts_with("Paired."));
    assert_eq!(
        bot.channel.owner(),
        Some(Paired {
            user: UserId::new(OWNER),
            chat: ChatId::new(OWNER)
        })
    );
}

#[test]
fn a_wrong_code_a_bare_start_or_a_group_does_not_pair() {
    let mut bot = waiting();
    let out = bot.updates(vec![
        text(2, OWNER, OWNER, None, "/start nope"),
        text(3, OWNER, OWNER, None, "/start"),
        text(4, -500, OWNER, None, &format!("/start {CODE}")),
        text(5, STRANGER, STRANGER, None, &format!("/start {CODE} extra")),
    ]);
    assert_eq!(out, [Effect::Poll { offset: Some(6) }]);
    assert_eq!(bot.channel.owner(), None);
}

#[test]
fn the_code_is_good_for_ten_minutes_and_then_the_wait_ends() {
    let mut bot = waiting();
    assert_eq!(
        bot.channel.next_due(),
        Some(bot.now.after(Duration::from_secs(600)))
    );
    assert_eq!(bot.due(), [Effect::State(PairingState::Expired)]);
    let late = bot.updates(vec![text(2, OWNER, OWNER, None, &format!("/start {CODE}"))]);
    assert!(
        late.is_empty(),
        "a late code pairs nothing and the poll stops"
    );
    assert_eq!(bot.channel.owner(), None);
}

#[test]
fn the_first_to_bring_the_code_pairs_and_a_paired_bot_never_pairs_again() {
    let mut bot = waiting();
    let out = bot.updates(vec![
        text(2, STRANGER, STRANGER, None, &format!("/start {CODE}")),
        text(3, OWNER, OWNER, None, &format!("/start {CODE}")),
    ]);
    let paired = out.iter().filter(|e| matches!(e, Effect::State(_))).count();
    assert_eq!(paired, 1);
    assert_eq!(
        bot.channel.owner().map(|p| p.user),
        Some(UserId::new(STRANGER))
    );
    let again = PairingCode::try_from("other".to_owned()).unwrap();
    assert!(
        bot.feed(Input::Pair(again)).is_empty(),
        "a paired bot never pairs again"
    );
}

#[test]
fn a_stranger_is_told_once_that_the_bot_is_private_and_reaches_nothing() {
    let mut bot = Bot::paired();
    let out = bot.updates(vec![
        text(10, STRANGER, STRANGER, None, "hello"),
        text(11, STRANGER, STRANGER, None, "/new"),
        text(12, -700, STRANGER, Some(3), "in a group"),
    ]);
    let settled = effects(&bot.settle(out));
    assert_eq!(said(&settled), [PRIVATE]);
    let to = apis(&settled)
        .into_iter()
        .find_map(|api| match api {
            Api::SendMessage { chat, .. } => Some(*chat),
            _ => None,
        })
        .unwrap();
    assert_eq!(to, ChatId::new(STRANGER));
    let notes: Vec<_> = settled
        .iter()
        .filter_map(|e| match e {
            Effect::Note(Note::Stranger { chat }) => Some(chat.get()),
            _ => None,
        })
        .collect();
    assert_eq!(notes, [STRANGER, -700]);
    assert!(settled.iter().all(|e| matches!(
        e,
        Effect::Call { .. } | Effect::Note(_) | Effect::Poll { .. }
    )));
}

#[test]
fn a_bot_paired_before_polls_at_once_and_knows_its_topics() {
    let paired = Paired {
        user: UserId::new(OWNER),
        chat: ChatId::new(OWNER),
    };
    let mut channel = Channel::paired(Settings::default(), paired, []);
    let mut out = Vec::new();
    channel.start(&mut out);
    assert_eq!(out, [Effect::Poll { offset: None }]);
    out.clear();
    channel.on(Now::from_millis(5), Input::PollFailed, &mut out);
    assert_eq!(out, []);
    assert_eq!(channel.next_due(), Some(Now::from_millis(5_005)));
    channel.on(Now::from_millis(5_005), Input::Due, &mut out);
    assert_eq!(out, [Effect::Poll { offset: None }]);
}

#[test]
fn a_pairing_code_is_what_a_deep_link_carries() {
    for good in ["a", "A-z_09", &"x".repeat(64)] {
        assert!(PairingCode::try_from(good.to_owned()).is_ok(), "{good}");
    }
    for bad in ["", "has space", "ünï", &"x".repeat(65), "a+b"] {
        assert!(PairingCode::try_from(bad.to_owned()).is_err(), "{bad}");
    }
}
