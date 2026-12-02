//! Tests of a board inside a work session: it is a pane of the session it was opened from and
//! never a row of the side, it moves when it is opened from another session, and its cards
//! remember the session of whoever added them.

use serde_json::json;

use super::super::Call;
use super::super::tests::{caller, desk};
use crate::browser::Asked;
use crate::layout;
use crate::testing::Scratch;

/// The tab pane `key` is in.
fn tab_of(desk: &crate::desk::Desk, key: &str) -> layout::Tab {
    let row = crate::lock(&desk.ledger)[key].0;
    (desk.feed.store())
        .read(|db| {
            let tab = layout::tab_of(db, row)?.unwrap();
            Ok(layout::tab(db, tab)?.unwrap())
        })
        .unwrap()
}

/// The tabs the side lists: every tab of the project's workspace.
fn tabs(desk: &crate::desk::Desk) -> usize {
    (desk.feed.store())
        .read(|db| {
            let window = layout::windows(db)?
                .first()
                .map(|window| window.id)
                .unwrap();
            let spaces = layout::workspaces(db, window)?;
            Ok(spaces
                .iter()
                .map(|space| layout::tabs(db, space.id).unwrap().len())
                .sum())
        })
        .unwrap()
}

/// Two work sessions (`t1`, `t2`) of the project in `scratch`, and the person's call.
fn sessions(desk: &crate::desk::Desk, scratch: &Scratch) -> (crate::desk::tests::Caller, String) {
    let mine = caller(desk, scratch.path(), None);
    let person = Call {
        person: true,
        ..mine.call()
    };
    let group = crate::projects::key(person.project.id);
    desk.person_does(&person, &group, &Asked::WorkSession)
        .unwrap();
    desk.person_does(&person, &group, &Asked::WorkSession)
        .unwrap();
    (mine, group)
}

#[test]
fn a_board_opened_from_a_session_is_a_pane_of_it_and_no_row_of_the_side() {
    let (desk, scratch) = (desk(), Scratch::new());
    let (mine, _) = sessions(&desk, &scratch);
    let from = |key| Call {
        from: Some(key),
        ..mine.call()
    };
    desk.window(&from("t1"), &json!({"action": "open", "kind": "board"}))
        .unwrap();
    let (first, second) = (tab_of(&desk, "t1"), tab_of(&desk, "t2"));
    let board = crate::lock(&desk.ledger)["b1"].0;
    assert!(
        first.tree.stacked().contains(&board),
        "a document of the centre stack"
    );
    assert!(!second.tree.holds(&board));
    assert_eq!(
        tabs(&desk),
        2,
        "the side lists the two sessions and nothing else"
    );
    assert_eq!(
        desk.board_session("b1"),
        Some((first.id, format!("Work Session {}", first.id)))
    );

    // Opened from the other session, the one board moves there: one pane, one key.
    desk.window(&from("t2"), &json!({"action": "open", "kind": "board"}))
        .unwrap();
    let (first, second) = (tab_of(&desk, "t1"), tab_of(&desk, "t2"));
    assert!(!first.tree.holds(&board), "it left the first session");
    assert!(second.tree.stacked().contains(&board));
    assert_eq!(desk.board_session("b1").map(|(id, _)| id), Some(second.id));
    assert_eq!(tabs(&desk), 2);
    let keys: Vec<String> = crate::lock(&desk.ledger)
        .keys()
        .filter(|k| k.starts_with('b'))
        .cloned()
        .collect();
    assert_eq!(keys, ["b1"]);
    desk.shutdown();
}

#[test]
fn the_persons_board_opens_in_the_session_in_sight_or_in_a_new_one() {
    let (desk, scratch) = (desk(), Scratch::new());
    let mine = caller(&desk, scratch.path(), None);
    let person = Call {
        person: true,
        ..mine.call()
    };
    let group = crate::projects::key(person.project.id);
    // A project with no session: the board makes one, a shell with the board beside it.
    desk.person_does(&person, &group, &Asked::Board).unwrap();
    let session = tab_of(&desk, "t1");
    assert!(session.work);
    assert_eq!(tab_of(&desk, "b1").id, session.id);
    assert_eq!(tabs(&desk), 1);
    // Pressed again, it is shown where it is: no second session.
    desk.person_does(&person, &group, &Asked::Board).unwrap();
    assert_eq!(tabs(&desk), 1);
    desk.shutdown();
}

#[test]
fn a_card_remembers_the_session_of_the_agent_or_the_person_who_added_it() {
    let (desk, scratch) = (desk(), Scratch::new());
    let (mine, _) = sessions(&desk, &scratch);
    let from = |key| Call {
        from: Some(key),
        ..mine.call()
    };
    desk.window(&from("t1"), &json!({"action": "open", "kind": "board"}))
        .unwrap();
    let (first, second) = (tab_of(&desk, "t1").id, tab_of(&desk, "t2").id);
    let add = |key, title| {
        let asked = json!({"action": "interact", "tab": "b1", "op": "add", "title": title});
        desk.window(&from(key), &asked).unwrap();
    };
    add("t1", "from the first");
    add("t2", "from the second");
    // A call from no terminal is from no session; the call's own `tab` is the board, not the
    // card's tab, and a `work_session` the person's page sends is not believed.
    let asked = json!({"action": "interact", "tab": "b1", "op": "add", "title": "from nowhere"});
    desk.window(&mine.call(), &asked).unwrap();
    desk.person_on_board(
        mine.project.id,
        r#"{"op": "add", "title": "typed", "work_session": 99}"#,
    );
    let cards = crate::lock(&desk.boards)[&mine.project.id]
        .board
        .cards
        .clone();
    let sessions: Vec<_> = cards.iter().map(|card| card.session).collect();
    assert_eq!(sessions, [Some(first), Some(second), None, Some(first)]);
    assert!(cards.iter().all(|card| card.tab.is_none()), "{cards:?}");
    // A card taken from a session without one takes that session.
    desk.window(
        &from("t2"),
        &json!({"action": "interact", "tab": "b1", "op": "take", "card": "c3"}),
    )
    .unwrap();
    let kept = crate::lock(&desk.boards)[&mine.project.id]
        .board
        .card("c3")
        .unwrap()
        .session;
    assert_eq!(kept, Some(second));
    desk.shutdown();
}

#[test]
fn a_card_the_person_runs_takes_the_session_the_board_is_shown_in() {
    let (desk, scratch) = (desk(), Scratch::new());
    let (mine, group) = sessions(&desk, &scratch);
    let from = Call {
        from: Some("t2"),
        ..mine.call()
    };
    desk.window(&from, &json!({"action": "open", "kind": "board"}))
        .unwrap();
    let second = tab_of(&desk, "t2");
    desk.person_on_board(
        mine.project.id,
        r#"{"op": "add", "title": "Cart", "to": "todo"}"#,
    );
    desk.person_on_board(
        mine.project.id,
        r#"{"op": "run", "card": "c1", "agent": "codex", "who": "x"}"#,
    );
    let card = crate::lock(&desk.boards)[&mine.project.id].board.cards[0].clone();
    assert_eq!(card.session, Some(second.id));
    let _ = group;
    desk.shutdown();
}
