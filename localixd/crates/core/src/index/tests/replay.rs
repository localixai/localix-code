//! Reconnect against a forward model (V1). Scope is checked on each recorded change (S1),
//! including when the same session appears on both sides of a folder boundary.

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ext::sessions::SessionOp;
use localixd_contracts::frame::ToClient;
use localixd_contracts::ids::{HarnessId, SessionId, TurnId};
use localixd_contracts::json::Json;
use localixd_contracts::meta::{TurnConfidence, TurnEnded, TurnSource};
use localixd_contracts::stream::Cursor;
use localixd_contracts::time::Timestamp;
use proptest::prelude::*;
use proptest::test_runner::RngSeed;

use super::super::changes::{Changes, Where};
use crate::harnesses::Pool;
use crate::numbered::CHANGES_KEPT;
use crate::numbered::epoch_of;
use crate::{ConnId, Effect, Speaks, World};

fn location(visible: bool) -> Where {
    Where {
        folder: if visible { "/shown" } else { "/hidden" }.to_owned(),
        harness: HarnessId::try_from("alpha".to_owned()).unwrap(),
    }
}

proptest! {
    #![proptest_config(ProptestConfig {
        rng_seed: RngSeed::Fixed(20_261_212),
        failure_persistence: None,
        ..ProptestConfig::default()
    })]

    #[test]
    fn replay_keeps_last_visible_change_in_order(
        events in proptest::collection::vec((0..16_u8, any::<bool>()), 0..128),
        skip in 0..128_usize,
    ) {
        let mut feed = Changes::new(epoch_of(0, 1));
        let mut after = feed.cursor();
        let mut expected = Vec::new();
        for (i, (key, visible)) in events.into_iter().enumerate() {
            let id = SessionId::new(format!("s-{key}"));
            let change = feed.add(location(visible), SessionOp::Deleted, id.clone(), None);
            if i < skip {
                after = feed.cursor();
            } else if visible {
                expected.retain(|(other, _)| other != &id);
                expected.push((id, change));
            }
        }
        let got = feed.since(&after, |at| at.folder == "/shown");
        prop_assert!(!got.reset);
        prop_assert_eq!(got.cursor, feed.cursor());
        prop_assert_eq!(got.changes, expected.into_iter().map(|(_, change)| change).collect::<Vec<_>>());
    }
}

#[test]
fn the_oldest_retained_change_is_replayable_but_a_gap_resets() {
    let epoch = epoch_of(0, 1);
    let mut feed = Changes::new(epoch.clone());
    let zero = feed.cursor();
    let id = SessionId::new("one".to_owned());
    feed.add(location(true), SessionOp::Deleted, id.clone(), None);
    let boundary = feed.cursor();
    for _ in 0..CHANGES_KEPT {
        feed.add(location(true), SessionOp::Deleted, id.clone(), None);
    }
    let head = feed.cursor();
    let all = feed.since(&boundary, |_| true);
    assert!(!all.reset);
    assert_eq!(all.changes.len(), 1);
    assert_eq!(all.changes[0].cursor.as_ref(), Some(&head));
    let current = feed.since(&head, |_| panic!("already current"));
    assert!(!current.reset);
    assert_eq!(current.changes, vec![]);
    let future = Cursor::new(epoch, head.seq() + 1).unwrap();
    let other = Cursor::new(epoch_of(0, 2), head.seq()).unwrap();
    for cursor in [zero, future, other] {
        let lost = feed.since(&cursor, |_| panic!("cannot replay"));
        assert!(lost.reset);
        assert_eq!(lost.changes, vec![]);
        assert_eq!(lost.cursor, head);
    }
}

#[test]
fn a_turns_end_is_given_after_its_cursor_and_a_cursor_before_the_oldest_kept_is_lost() {
    let mut feed = Changes::new(epoch_of(0, 1));
    let id = SessionId::new("one".to_owned());
    let zero = feed.cursor();
    let ended = |turn: usize| TurnEnded {
        session_id: id.clone(),
        turn_id: TurnId::new(format!("t-{turn}")),
        at: Timestamp::from_unix_millis(0).unwrap(),
        stop_reason: None,
        source: TurnSource::Harness.into(),
        confidence: TurnConfidence::Authoritative.into(),
    };
    feed.add(location(true), SessionOp::Updated, id.clone(), None);
    feed.turn_ended(location(true), ended(0));
    feed.turn_ended(location(false), ended(1));
    let one = feed.cursor();
    let shown = |at: &Where| at.folder == "/shown";
    assert_eq!(feed.since(&zero, shown).ended, vec![ended(0)]);
    assert_eq!(feed.since(&one, |_| true).ended, vec![]);
    feed.add(location(true), SessionOp::Updated, id.clone(), None);
    for turn in 2..=CHANGES_KEPT {
        feed.turn_ended(location(true), ended(turn));
    }
    assert!(
        feed.since(&zero, |_| true).reset,
        "the first end is dropped"
    );
    let since = feed.since(&one, |_| true);
    assert!(!since.reset);
    assert_eq!(since.changes.len(), 1);
    assert_eq!(since.ended.len(), CHANGES_KEPT - 1);
}

#[test]
fn only_subscribed_peers_in_scope_receive_the_same_change() {
    let mut world = World::new("0".to_owned(), Pool::new(vec![], None), 1, 0);
    let mut index = super::super::Index::default();
    let mut hidden = DeviceGrant::owner();
    hidden.folders = Some(vec!["/hidden".to_owned()]);
    for (id, grant, speaks) in [
        (1, DeviceGrant::owner(), Speaks::Extension),
        (2, hidden, Speaks::Extension),
        (3, DeviceGrant::owner(), Speaks::Extension),
        (4, DeviceGrant::owner(), Speaks::Plain),
    ] {
        world.peers.open(ConnId::new(id), grant);
        world.peers.initialized(ConnId::new(id), speaks);
    }
    world.peers.open(ConnId::new(5), DeviceGrant::owner());
    let zero = index.changes(&mut world).cursor();
    index.tell(
        &mut world,
        location(true),
        SessionOp::Deleted,
        SessionId::new("s-1".to_owned()),
        None,
    );
    let replay = index.changes(&mut world).since(&zero, |_| true);
    let expected = Json::of(&replay.changes[0]).unwrap();
    let told: Vec<_> = world
        .out
        .iter()
        .filter_map(|effect| {
            if let Effect::Client(conn, ToClient::Notify { method, params }) = effect {
                Some((*conn, *method, params))
            } else {
                None
            }
        })
        .collect();
    assert_eq!(
        told,
        vec![
            (ConnId::new(1), "_ai.localix/sessions/changed", &expected),
            (ConnId::new(3), "_ai.localix/sessions/changed", &expected),
        ]
    );
}
