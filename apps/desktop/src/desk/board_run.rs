//! A card the person runs from the board, in a chat (`chat`): the card goes to Doing as the
//! chat's own (a worker named `chat-c3`), and a new chat of the person's sends, as its first
//! message, a prompt that says which card is its and how the board is worked. The desk knows
//! nothing more of the agent: it works the card as any worker does.

use serde_json::Value;

/// The board's word for a run in a chat: the one way a card is run.
const IN_CHAT: &str = "chat";

/// What starts once the board has taken the run: a chat of the person's, on its default agent,
/// and its first message.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Started {
    pub(super) prompt: String,
}

/// The person's `action` on the board, made ready for the board: a `run` names its worker (`who`,
/// the run's worker on the board) and gives what to start; any other action is the board's as it
/// is.
pub(super) fn prepared(mut action: Value) -> Result<(Value, Option<Started>), String> {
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
    if agent != IN_CHAT {
        return Err(format!(
            "a card runs in a chat (`{IN_CHAT}`), not `{agent}`"
        ));
    }
    let who = format!("{agent}-{card}");
    let prompt = prompt(&card, &who);
    action["who"] = Value::String(who);
    Ok((action, Some(Started { prompt })))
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
