//! The board as a chat is told it: the cards nearest to done first, at most a hundred, the open
//! card only while it is on the board; the board page's post that says which card it shows; and
//! a chat of the project told the cards and the open one as they change, reading one whole.

use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};

use super::super::tests::{caller, desk};
use super::{OpenCard, open_card, told};
use crate::board::{Board, Card, Column};
use crate::kind::testing::{ECHO, Echo};
use crate::kind::{Gathered, Source};
use crate::testing::Scratch;

/// The kind of a chat: a document kind whose tab is a session's companion.
static CHAT: crate::kind::About = crate::kind::About {
    id: "chat",
    letter: 'c',
    document: true,
    ..ECHO
};

/// The board the chat's kind was last told, once it was told one.
fn last_board(echo: &Echo) -> Option<Value> {
    let heard = echo.heard();
    let told = heard
        .iter()
        .rev()
        .find_map(|heard| heard.strip_prefix("told sources "))?;
    Some(serde_json::from_str::<Value>(told).unwrap()["board"].clone())
}

fn card(id: &str, title: &str, column: Column) -> Card {
    Card {
        id: id.into(),
        title: title.into(),
        note: String::new(),
        column,
        who: None,
        blocked: None,
        result: None,
        tab: None,
        session: None,
        history: vec![],
    }
}

fn board(cards: Vec<Card>) -> Board {
    Board {
        cards,
        ..Board::default()
    }
}

#[test]
fn the_cards_being_done_come_first_with_their_column_as_shown() {
    let board = board(vec![
        card("c1", "Idea", Column::Backlog),
        card("c2", "Shipped", Column::Done),
        card("c3", "Fix the login", Column::Doing),
        card("c4", "Write docs", Column::Todo),
        card("c5", "Check it", Column::Review),
    ]);
    let ids: Vec<_> = told(&board, None)["cards"]
        .as_array()
        .unwrap()
        .iter()
        .map(|card| {
            (
                card["id"].as_str().unwrap().to_owned(),
                card["column"].clone(),
            )
        })
        .collect();
    assert_eq!(
        ids,
        vec![
            ("c3".into(), json!("Doing")),
            ("c5".into(), json!("Review")),
            ("c4".into(), json!("Todo")),
            ("c1".into(), json!("Backlog")),
            ("c2".into(), json!("Done")),
        ]
    );
}

#[test]
fn a_chat_is_told_at_most_a_hundred_cards() {
    let many = (0..150)
        .map(|n| card(&format!("c{n}"), "t", Column::Todo))
        .collect();
    assert_eq!(
        told(&board(many), None)["cards"].as_array().unwrap().len(),
        100
    );
}

#[test]
fn the_open_card_is_told_only_while_it_is_on_the_board() {
    let board = board(vec![card("c3", "Fix the login", Column::Doing)]);
    assert_eq!(told(&board, Some("c3"))["open"], json!("c3"));
    assert_eq!(told(&board, Some("c9"))["open"], json!(null));
    assert_eq!(told(&board, None)["open"], json!(null));
}

#[test]
fn the_board_page_says_which_card_it_shows_and_nothing_else_opens_one() {
    assert_eq!(
        open_card(r#"{"op":"open","card":"c3"}"#),
        Some(OpenCard(Some("c3".into())))
    );
    assert_eq!(
        open_card(r#"{"op":"open","card":null}"#),
        Some(OpenCard(None))
    );
    assert_eq!(open_card(r#"{"op":"move","card":"c3","to":"done"}"#), None);
    assert_eq!(open_card("not json"), None);
}

#[test]
fn a_chat_is_told_its_projects_cards_and_the_one_open_on_the_board_and_reads_one_whole() {
    let echo = Arc::new(Echo {
        about: Some(&CHAT),
        companion: true,
        ..Echo::default()
    });
    crate::kind::install(vec![Arc::clone(&echo) as Arc<dyn crate::kind::Kind>]);
    let scratch = Scratch::new();
    let desk = desk();
    let me = caller(&desk, scratch.path(), None);
    let project = me.call().project.id;
    desk.made(&me.call(), &CHAT, &json!({})).unwrap();
    desk.chat_ready("c1");
    let last = |echo: &Echo| last_board(echo).unwrap_or_else(|| panic!("{:?}", echo.heard()));
    assert_eq!(last(&echo), json!({"cards": [], "open": null}));

    // The person adds a card on the board: the chat is told it, by the board's change.
    desk.board(&me.call(), &json!({"op": "show"})).unwrap();
    desk.person_on_board(
        project,
        r#"{"op":"add","title":"Fix the login","to":"todo"}"#,
    );
    assert!(desk.feed.settled(Duration::from_secs(5)));
    let board = last(&echo);
    let card = board["cards"][0]["id"].as_str().unwrap().to_owned();
    assert_eq!(board["cards"][0]["title"], "Fix the login");
    assert_eq!(board["cards"][0]["column"], "Todo");

    // The board shows it, then shows none: the chat is told each.
    let open = json!({"op": "open", "card": card}).to_string();
    desk.person_on_board(project, &open);
    assert_eq!(last(&echo)["open"], json!(card));
    desk.person_on_board(project, r#"{"op":"open","card":null}"#);
    assert!(last(&echo)["open"].is_null());

    // A message takes the card whole; one no longer on the board is refused with why.
    let source = Source::Card { card };
    let Gathered { text, .. } = desk.chat_gather("c1", scratch.path(), &source).unwrap();
    assert!(text.contains("Fix the login"), "{text}");
    let gone = Source::Card { card: "c99".into() };
    assert!(desk.chat_gather("c1", scratch.path(), &gone).is_err());
}
