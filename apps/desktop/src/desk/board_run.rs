//! A card run by a coding agent the person picks on the board: the card goes to Doing as the
//! agent's own (a worker named `codex-c3`), and the agent starts in a terminal of the person's,
//! in the project's folder, on a first prompt that says which card is its and how the board is
//! worked; or, run in a chat (`chat`), a new chat of the person's sends that prompt as its first
//! message (worker `chat-c3`). The desk knows nothing more of the agent: it works the card as
//! any worker does.

use serde_json::Value;

/// The board's word for a run in a chat rather than an agent's program.
const IN_CHAT: &str = "chat";

/// What starts once the board has taken the run, and the worker's name on the board (`who`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Started {
    /// An agent's program in a terminal: its command line (its first prompt in it) and the
    /// terminal's title.
    Terminal {
        command: String,
        title: String,
        who: String,
    },
    /// A chat of the person's, on its default agent: its first message.
    Chat { prompt: String, who: String },
}

/// The person's `action` on the board, made ready for the board: a `run` names its worker
/// (`who`) and gives what to start; any other action is the board's as it is.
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
    let prompt = prompt(&card, &who);
    let started = if agent == IN_CHAT {
        Started::Chat {
            prompt,
            who: who.clone(),
        }
    } else {
        let command = start(&agent, &prompt)?;
        let title = format!("{card} · {}", command.split(' ').next().unwrap_or(&agent));
        Started::Terminal {
            command,
            title,
            who: who.clone(),
        }
    };
    action["who"] = Value::String(who);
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
