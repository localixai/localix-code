//! A card run by a coding agent the person picks on the board: the card goes to Doing as the
//! agent's own (a worker named `codex-c3`), and the agent starts in a terminal of the person's,
//! in the project's folder, on a first prompt that says which card is its and how the board is
//! worked. The desk knows nothing more of the agent: it works the card as any worker does.

use serde_json::Value;

/// A terminal to start once the board has taken the run: its command line and its title.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Started {
    pub(super) command: String,
    pub(super) title: String,
    /// The worker's name on the board.
    pub(super) who: String,
}

/// The person's `action` on the board, made ready for the board: a `run` names its worker
/// (`who`) and gives the terminal to start; any other action is the board's as it is.
pub(super) fn prepared(
    mut action: Value,
    start: impl Fn(&str, &str) -> Result<String, String>,
) -> Result<(Value, Option<Started>), String> {
    if action.get("op").and_then(Value::as_str) != Some("run") {
        return Ok((action, None));
    }
    let word = |name: &str| {
        (action.get(name).and_then(Value::as_str))
            .map(|text| text.trim().to_ascii_lowercase())
            .filter(|text| !text.is_empty())
            .ok_or_else(|| format!("`{name}` is needed"))
    };
    let (agent, card) = (word("agent")?, word("card")?);
    let who = format!("{agent}-{card}");
    let command = start(&agent, &prompt(&card, &who))?;
    action["who"] = Value::String(who.clone());
    let title = format!("{card} · {}", command.split(' ').next().unwrap_or(&agent));
    let started = Started {
        command,
        title,
        who,
    };
    Ok((action, Some(started)))
}

/// What the agent is told first: its card, its name on the board, and how to work it there.
pub(super) fn prompt(card: &str, who: &str) -> String {
    format!(
        "Work card {card} of this project's board in Localix Code as its worker {who}: it is \
         already yours in Doing. Read it in `.localix/board.json` (the card with id {card}) and \
         do what its title and note ask. When it is done and checked, say what you did and how \
         you checked it; the person moves the card on the board."
    )
}

#[cfg(test)]
#[path = "board_run_tests.rs"]
mod tests;
