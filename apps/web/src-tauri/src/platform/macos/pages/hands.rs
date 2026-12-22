//! The agent's hands in a page (TERM-136), the shell's pure part: the probe (`packages/hands`'
//! `probe/`, built by the page's build and sent once, `page_hands_install`) is put into Localix's
//! content world of a document that has none, after a shim that carries its posts to Localix's
//! message handler (`scripts/hands-shim.js`); each call is one of the probe's named calls, never a
//! script of the agent's (`CALLS`), made through its one way in (`scripts/hands-call.js`) under an
//! ask, with the page's load as the word its reply carries back. A reply is read back here, held
//! to its bound, and told as a `hands` event; a call whose document went on before it answered is
//! told lost, since it may have done its work.

use serde::Serialize;
use serde_json::{Value, json};

const SHIM: &str = include_str!("scripts/hands-shim.js");
const CALL: &str = include_str!("scripts/hands-call.js");

/// The probe's calls the app makes: the agent's hands' reads, an act on a ref, keys, a scroll, a
/// look for a text, a wait for one, where an element sits, and the person's selection a message's
/// page chip carries. None of them runs a script of the agent's.
pub(crate) const CALLS: [&str; 11] = [
    "snapshot",
    "act",
    "settle",
    "scroll",
    "seek",
    "read",
    "keys",
    "locate",
    "wait",
    "ready",
    "selection",
];

/// The calls that act in the page: what it asks its server for from there on is theirs.
pub(crate) const ACTS: [&str; 2] = ["act", "keys"];

/// The one call the shell answers itself, no probe: whether what the last act had the page ask its
/// own site for has come (`Answers`), told once it has or was waited for long enough
/// (`crate::pages::requests`).
pub(crate) const ANSWERS: &str = "answers";

/// What `ANSWERS` comes to, as `apps/web/src/host/hands/mac-page.ts` reads it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Answers {
    /// The act asked for nothing that is still out.
    None,
    /// The answers came, or did not in time.
    Came,
    /// The page went on to another document meanwhile.
    Gone,
}

impl From<Answers> for Outcome {
    fn from(answers: Answers) -> Self {
        let word = match answers {
            Answers::None => "none",
            Answers::Came => "came",
            Answers::Gone => "gone",
        };
        Self::Reply(json!({ "ok": word }))
    }
}

/// The probe's one way in, on its world's `window` (probe/evaluate.ts).
const ENTRY: &str = "__dloop_call";
/// The key a call carries to be the native side's: the probe's own placeholder, which no script of
/// the page reaches in Localix's world.
const KEY: &str = "__CALL_KEY__";

/// The most the probe's source may be, and the most a reply may be.
pub(crate) const MOST_SOURCE: usize = 4 * 1024 * 1024;
pub(crate) const MOST_REPLY: usize = 4 * 1024 * 1024;

/// What a hands call came to.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Outcome {
    /// The probe's reply: `ok` or `err`, and what the page told since its last reply (`told`).
    Reply(Value),
    /// The document went on to another before the call answered: it may have done its work.
    Lost(bool),
    /// The call reached no probe, or the page could not be acted in: nothing was done.
    Error(String),
}

/// What the call script says as it runs: the probe took the call, the document has no probe yet,
/// or the probe refused it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Called {
    Taken,
    Missing,
    Refused,
}

/// The call script's answer read; none for any other text.
pub(crate) fn called_of(answer: &str) -> Option<Called> {
    match answer {
        "called" => Some(Called::Taken),
        "missing" => Some(Called::Missing),
        "refused" => Some(Called::Refused),
        _ => None,
    }
}

/// Whether `name` is a call of the hands, or why it is refused.
pub(crate) fn allowed(name: &str) -> Result<(), String> {
    if CALLS.contains(&name) {
        return Ok(());
    }
    Err(format!("`{name}` is no call the page's hands make"))
}

/// The script of call `name` (one of `CALLS`) with `args` under `ask`, its reply carrying back
/// `word`.
pub(crate) fn call_script(ask: u64, word: &str, name: &str, args: &Value) -> String {
    let quoted = |text: &str| Value::String(text.to_owned()).to_string();
    format!(
        "{CALL}({}, {}, {}, {}, {}, {args})",
        quoted(ENTRY),
        quoted(KEY),
        quoted(&ask.to_string()),
        quoted(word),
        quoted(name),
    )
}

/// The script that puts the shim, then the probe, into a document; it answers `installed`.
pub(crate) fn install_script(probe: &str) -> String {
    format!("{SHIM}\n;{probe}\n;'installed'")
}

/// A reply the probe posted through the shim: its call's ask, the word it carried, the reply.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Reply {
    pub(crate) ask: u64,
    pub(crate) word: String,
    pub(crate) outcome: Outcome,
}

/// A post of the shim's (`{"kind":"hands","body"}`, the body the probe's sealed message: a token
/// line, then JSON) read as a reply; none for any other post, a message that answers no call, or a
/// post past `MOST_REPLY`, which is never parsed: its call ends at the bound the app's side gives
/// it.
pub(crate) fn reply_of(posted: &str) -> Option<Reply> {
    if posted.len() > MOST_REPLY {
        return None;
    }
    let post: Value = serde_json::from_str(posted).ok()?;
    if post.get("kind")?.as_str()? != "hands" {
        return None;
    }
    let body = post.get("body")?.as_str()?;
    let (_, json) = body.split_once('\n')?;
    let mut message: Value = serde_json::from_str(json).ok()?;
    let ask = message.get("id")?.as_str()?.parse::<u64>().ok()?;
    let word = message.get("word")?.as_str()?.to_owned();
    let object = message.as_object_mut()?;
    object.remove("id");
    object.remove("word");
    Some(Reply {
        ask,
        word,
        outcome: Outcome::Reply(message),
    })
}

/// Whether the probe's `source` is taken, given the one taken already this run (`kept`): the
/// first is; the same again changes nothing; any other is refused, so no later script of the
/// app's page puts other code into the pages' world.
pub(crate) fn takes_probe(kept: Option<&str>, source: &str) -> Result<bool, String> {
    if source.len() > MOST_SOURCE {
        return Err("the probe is larger than a page takes".to_owned());
    }
    match kept {
        None => Ok(true),
        Some(kept) if kept == source => Ok(false),
        Some(_) => Err("the pages' probe is set once a run, and it is set already".to_owned()),
    }
}

#[cfg(test)]
#[path = "hands_tests.rs"]
mod tests;
