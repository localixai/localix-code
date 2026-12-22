//! What Android's page view says (TERM-136; `PageView.kt`, sent over the channel the shell gave it
//! as each page opened): a load started and committed, its facts now, why it failed, a file it
//! came to, an address it asked a new window for, and a post of the pick, with the origin of the
//! document that posted it. Also the answer of a script the view ran (`evaluateJavascript`, which
//! answers the script's value as JSON) and the origin of an address, which a post is held to.
//! A page whose renderer ended says it is gone.
//! Pure.

use serde::Deserialize;

use super::state::Facts;

/// One thing the view says.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum Heard {
    /// A load starts in the main frame.
    Started,
    /// A navigation of the main frame committed: a new document.
    Committed,
    /// The page's facts now.
    Changed(Facts),
    /// The main frame's load failed: `WebViewClient`'s code and the network stack's words.
    Failed { code: i64, said: String },
    /// The page came to a file, which pages do not keep: its address and its name.
    Download {
        #[serde(default)]
        url: String,
        #[serde(default)]
        name: String,
    },
    /// A link or a script asked for a new window at `url`.
    Window { url: String },
    /// The pick posted `body` from a document of `origin` (main frame only).
    Posted { body: String, origin: String },
    /// The page's renderer ended, and the view with it.
    Gone,
}

/// What the view said, read; none when it is no word of the view's.
pub(crate) fn heard_of(text: &str) -> Option<Heard> {
    serde_json::from_str(text).ok()
}

/// The page a word names.
#[derive(Deserialize)]
struct Of {
    id: String,
}

/// What the view said and the page it names, as the one channel carries every page's words.
pub(crate) fn heard_on(text: &str) -> Option<(String, Heard)> {
    let Of { id } = serde_json::from_str(text).ok()?;
    Some((id, heard_of(text)?))
}

/// The text a script answered, from the view's JSON of its value; none when it was no text.
pub(crate) fn ran(answer: &str) -> Option<String> {
    serde_json::from_str::<String>(answer).ok()
}

/// The web origin of `url` (`scheme://host[:port]`, the scheme's own port left out), read as a
/// browser reads the address, as Android names the origin of a post; none for an address that is
/// no web one.
pub(crate) fn origin_of(url: &str) -> Option<String> {
    let url = url::Url::parse(url).ok()?;
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    Some(url.origin().ascii_serialization())
}

#[cfg(test)]
#[path = "heard_tests.rs"]
mod tests;
