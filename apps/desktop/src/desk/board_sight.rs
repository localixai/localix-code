//! The board as its project's chats see it: the cards they can attach (`@` › Board), the card
//! open on the board (offered to their composers as what they sit beside), and one card's text
//! as a chat's message takes it when it goes. The board page says which card it shows
//! (`{"op": "open", "card": …}`); a chat is told again on that, and on every change of the
//! board (the feed's `chat-context` consumer).

use serde_json::{Value, json};

use super::Desk;
use crate::board::{self, Board, Column};
use crate::projects::ProjectId;

/// The most cards a chat is told of: the ones nearest to being done first.
const CARDS_TOLD: usize = 100;

/// The columns in the order a chat lists their cards: what is being done and waits for the
/// person first, then what is next, then what is past.
const ORDER: [Column; 6] = [
    Column::Doing,
    Column::Review,
    Column::Todo,
    Column::Backlog,
    Column::Done,
    Column::Discarded,
];

/// A board's cards as a chat is told them, `{id, title, column}`, in `ORDER`, at most
/// `CARDS_TOLD`; and the card open on it, where that is still one of them.
pub(super) fn told(board: &Board, open: Option<&str>) -> Value {
    let cards: Vec<Value> = (ORDER.iter())
        .flat_map(|column| {
            board
                .cards
                .iter()
                .filter(move |card| card.column == *column)
        })
        .take(CARDS_TOLD)
        .map(|card| json!({ "id": card.id, "title": card.title, "column": card.column.title() }))
        .collect();
    let open = open.filter(|id| board.cards.iter().any(|card| card.id == *id));
    json!({ "cards": cards, "open": open })
}

/// What a board page says it shows: a card by its id, or none.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct OpenCard(pub(super) Option<String>);

/// What a board page's post says it shows; none for any other post.
pub(super) fn open_card(posted: &str) -> Option<OpenCard> {
    let action: Value = serde_json::from_str(posted).ok()?;
    (action["op"] == "open").then(|| OpenCard(action["card"].as_str().map(str::to_owned)))
}

impl Desk {
    /// Project `project`'s board as its chats are told it: the board shown in a tab, else the
    /// one its row keeps; none where the project has no board yet.
    pub(super) fn board_told(&self, project: ProjectId) -> Value {
        if let Some(kept) = crate::lock(&self.boards).get(&project) {
            return told(&kept.board, kept.open.as_deref());
        }
        match (self.feed.store()).read(|db| board::store::load(db, project)) {
            Ok(board) => told(&board.unwrap_or_default(), None),
            Err(why) => {
                log::warn!("chat: the board of project {project} was not read: {why}");
                told(&Board::default(), None)
            }
        }
    }

    /// Card `card` of project `project`'s board, whole, as a chat's message takes it.
    pub(super) fn card_text(&self, project: ProjectId, card: &str) -> Result<String, String> {
        if let Some(kept) = crate::lock(&self.boards).get(&project) {
            return kept.board.card_text(card, board::now());
        }
        let kept = (self.feed.store()).read(|db| board::store::load(db, project))?;
        kept.unwrap_or_default().card_text(card, board::now())
    }

    /// The board page of project `project` shows card `card` (none: none), and the project's
    /// chats are told so.
    pub(super) fn board_opens(&self, project: ProjectId, OpenCard(card): OpenCard) {
        if let Some(kept) = crate::lock(&self.boards).get_mut(&project) {
            kept.open = card;
        }
        for key in self.chat_keys() {
            if (self.made_tab(&key)).is_some_and(|(_, _, of)| of == project) {
                self.tell_sources(&key);
            }
        }
    }
}

#[cfg(test)]
#[path = "board_sight_tests.rs"]
mod tests;
