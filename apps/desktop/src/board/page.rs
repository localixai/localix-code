//! The board's page in the window: six columns the person drags cards across, a card opened
//! beside them to edit, accept, send back or comment on. Its one script runs by its SHA-384, so
//! a page that was altered never runs one; the desk paints the board into it whole (`B`), and
//! what it refused (`E`).

use serde_json::{Value, json};

use super::Board;

/// The page's script after the pages' kit, and their SHA-384: the page's policy runs it by that hash.
const SCRIPT: &str = concat!(
    include_str!("../page/kit.js"),
    include_str!("board.bundle.js")
);
const SCRIPT_SHA384: &str = include_str!("board.sha384");

/// The page, titled `title`.
pub fn page(title: &str) -> String {
    crate::page::bundled("board", title, "", SCRIPT, SCRIPT_SHA384)
}

/// The frame that shows `board` whole: its tab `key`, the project it is `project`'s, now, the
/// coding agents installed that a card can be run by (`[{"id", "name"}]`), and the work session
/// it is shown inside (`session`: its id and the name the side shows it by), none when it is in
/// none. Each card carries its own `session`; the page filters by it while the person leaves the
/// filter on.
pub fn frame(
    board: &Board,
    (key, project): (&str, &str),
    now: u64,
    agents: &Value,
    session: Option<(i64, &str)>,
) -> String {
    let state = json!({
        "key": key,
        "project": project,
        "limit": board.limit,
        "now": now,
        "cards": board.cards,
        "agents": agents,
        "session": session.map(|(id, name)| json!({"id": id, "name": name})),
    });
    format!("B({})", crate::page::json(&state))
}

/// The frame that says the desk refused what the person did, and why.
pub fn refused(why: &str) -> String {
    format!("E({})", crate::page::json(&json!(why)))
}

#[cfg(test)]
#[path = "page_tests.rs"]
mod tests;
