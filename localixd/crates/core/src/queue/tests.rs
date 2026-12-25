//! The bounds over every session: the spent keys' day and number, and what all the queues hold.

use localixd_contracts::ext::queue::{PromptKey, QueuedState};
use localixd_contracts::ids::{DeviceId, SessionId};
use serde_json::json;

use super::decide::{self, Around};
use super::item::Item;
use super::line::Line;
use super::spent::{KEPT_MS, Spent};

fn key(n: usize) -> PromptKey {
    PromptKey::try_from(format!("k{n}")).unwrap()
}

#[test]
fn a_key_is_known_for_a_day_and_the_oldest_goes_first_past_the_most() {
    let session = SessionId::new("s".to_owned());
    let mut spent = Spent::default();
    spent.add(&session, &key(0), true, 0);
    spent.add(&session, &key(1), false, 10);
    assert_eq!(spent.state(&session, &key(0)), Some(QueuedState::Sent));
    assert_eq!(spent.state(&session, &key(1)), Some(QueuedState::Removed));
    spent.add(&session, &key(2), true, KEPT_MS + 5);
    assert_eq!(spent.state(&session, &key(0)), None, "its day is over");
    assert_eq!(spent.state(&session, &key(1)), Some(QueuedState::Removed));
    for n in 3..5_000 {
        spent.add(&session, &key(n), true, KEPT_MS + 5);
    }
    assert_eq!(spent.state(&session, &key(1)), None);
    assert_eq!(spent.state(&session, &key(4_999)), Some(QueuedState::Sent));
    assert_eq!(spent.state(&session, &key(4_999 - 4_096)), None);
    spent.forget(&session);
    assert_eq!(spent.state(&session, &key(4_999)), None);
}

/// Over every session together the queues hold so much and no more: what is left is all a prompt
/// may take, and one put in the place of another has the room that one leaves (S6).
#[test]
fn a_prompt_past_the_room_every_queue_has_together_is_refused() {
    let session = SessionId::new("s".to_owned());
    let prompt = |words: usize| json!([{ "type": "text", "text": "x".repeat(words) }]);
    let item =
        |n: usize, words: usize| Item::new(key(n), (DeviceId::local(), None), 0, prompt(words));
    let mut line = Line::new(0);
    line.items.insert(0, item(0, 1_000));
    let mut spent = Spent::default();
    let mut placed = |words: usize, instead: &[PromptKey]| {
        let around = Around {
            session: &session,
            spent: &mut spent,
            now: 0,
            free: false,
            room: 500,
        };
        decide::placed(&line, &around, item(1, words), (instead, false))
    };
    assert!(placed(400, &[]).is_ok());
    let refused = placed(500, &[]).unwrap_err();
    assert!(
        refused.contains("too much waits on this machine"),
        "{refused}"
    );
    assert!(placed(1_400, &[key(0)]).is_ok());
    assert!(placed(1_600, &[key(0)]).is_err());
}
