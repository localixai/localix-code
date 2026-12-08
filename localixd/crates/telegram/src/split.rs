//! An answer cut into messages Telegram takes: at most [`MESSAGE_LIMIT`] characters each,
//! counted as Telegram counts them (UTF-16 code units, so a character outside the basic plane
//! counts twice and the limit is never passed). Cuts fall between paragraphs where one is near,
//! then between lines, then between words; a code block is kept whole in one message when it
//! fits in one, and one too long for any message is cut at its lines into blocks of the same
//! language, each closed. Each message carries its HTML and the plain text it was made from, so
//! the shell can send it again as plain text when Telegram refuses the HTML.

use crate::markdown::{Block, blocks, code_html, code_plain, text_html};

/// The most characters a Telegram message holds.
pub const MESSAGE_LIMIT: usize = 4096;

/// The least limit [`pieces`] works with: room for a fence, a language and some code.
pub const LIMIT_LEAST: usize = 64;

/// A message's text, twice: as Telegram's HTML and as plain text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Text {
    /// For `parse_mode: "HTML"`.
    pub html: String,
    /// The same words with no markup to read: sent when Telegram refuses the HTML.
    pub plain: String,
}

impl Text {
    /// Plain words: escaped for the HTML, as they are for the plain text.
    #[must_use]
    pub fn plain(words: &str) -> Self {
        Self {
            html: crate::markdown::escape(words),
            plain: words.to_owned(),
        }
    }
}

/// How long `text` is to Telegram.
#[must_use]
pub fn units(text: &str) -> usize {
    text.encode_utf16().count()
}

/// The byte offset where a cut at `at` (a separator found there, `width` bytes long) falls.
fn after(found: Option<usize>, width: usize) -> Option<usize> {
    found.map(|at| at + width).filter(|cut| *cut > 0)
}

/// Where to cut `window`, the longest prefix that fits: past its middle at a paragraph, a line
/// or a word if one is there, else at the last such break, else at its end.
fn cut_in(window: &str) -> usize {
    let breaks = [
        after(window.rfind("\n\n"), 2),
        after(window.rfind('\n'), 1),
        after(window.rfind(' '), 1),
    ];
    let half = window.len() / 2;
    breaks
        .iter()
        .flatten()
        .find(|cut| **cut >= half)
        .or_else(|| breaks.iter().flatten().next())
        .copied()
        .unwrap_or(window.len())
}

/// `text` cut into pieces of at most `limit` units (at least 2, a character's most), in order;
/// joined, they are `text` exactly.
#[must_use]
pub fn split_text(text: &str, limit: usize) -> Vec<&str> {
    let limit = limit.max(2);
    let mut pieces = Vec::new();
    let mut rest = text;
    while !rest.is_empty() {
        let mut used = 0;
        let mut end = rest.len();
        for (at, c) in rest.char_indices() {
            used += c.len_utf16();
            if used > limit {
                end = at;
                break;
            }
        }
        let cut = if end == rest.len() {
            end
        } else {
            rest.get(..end).map_or(end, cut_in)
        };
        let Some((piece, tail)) = rest.split_at_checked(cut) else {
            break;
        };
        pieces.push(piece);
        rest = tail;
    }
    pieces
}

/// One unit packed into a message: prose, or a code block that fits in one.
enum Unit<'a> {
    Text(&'a str),
    Code(Option<&'a str>, &'a str),
}

impl Unit<'_> {
    fn plain(&self) -> String {
        match self {
            Unit::Text(text) => (*text).to_owned(),
            Unit::Code(lang, body) => code_plain(*lang, body),
        }
    }

    fn html(&self, out: &mut String) {
        match self {
            Unit::Text(text) => text_html(text, out),
            Unit::Code(lang, body) => code_html(*lang, body, out),
        }
    }
}

/// Paragraphs of `text`, each with the blank line after it.
fn paragraphs(text: &str) -> impl Iterator<Item = &str> {
    let mut rest = text;
    std::iter::from_fn(move || {
        if rest.is_empty() {
            return None;
        }
        let cut = rest.find("\n\n").map_or(rest.len(), |at| at + 2);
        let (paragraph, tail) = rest.split_at_checked(cut)?;
        rest = tail;
        Some(paragraph)
    })
}

/// Every unit of `markdown`, none longer than `limit` alone.
fn units_of(markdown: &str, limit: usize) -> Vec<Unit<'_>> {
    let mut found = Vec::new();
    for block in blocks(markdown) {
        match block {
            Block::Text(text) => {
                for paragraph in paragraphs(text) {
                    found.extend(split_text(paragraph, limit).into_iter().map(Unit::Text));
                }
            }
            Block::Code { lang, body } => {
                let fences = units(&code_plain(lang, ""));
                if units(&code_plain(lang, body)) <= limit {
                    found.push(Unit::Code(lang, body));
                } else {
                    let lines = split_text(body, limit.saturating_sub(fences));
                    found.extend(
                        lines.into_iter().map(|lines| {
                            Unit::Code(lang, lines.strip_suffix('\n').unwrap_or(lines))
                        }),
                    );
                }
            }
        }
    }
    found
}

/// `markdown` as the messages to send, in order: each at most `limit` units of plain text (and
/// so of the text Telegram shows from the HTML, which is never longer), none blank.
/// `limit` is taken as at least [`LIMIT_LEAST`].
#[must_use]
pub fn pieces(markdown: &str, limit: usize) -> Vec<Text> {
    let limit = limit.max(LIMIT_LEAST);
    let mut messages = Vec::new();
    let mut html = String::new();
    let mut plain = String::new();
    for unit in units_of(markdown, limit) {
        let more = unit.plain();
        if units(&plain) + units(&more) > limit {
            finish(&mut html, &mut plain, &mut messages);
        }
        unit.html(&mut html);
        plain.push_str(&more);
    }
    finish(&mut html, &mut plain, &mut messages);
    messages
}

/// The message gathered so far, trimmed, kept unless it is blank.
fn finish(html: &mut String, plain: &mut String, messages: &mut Vec<Text>) {
    let text = Text {
        html: html.trim().to_owned(),
        plain: plain.trim().to_owned(),
    };
    html.clear();
    plain.clear();
    if !text.plain.is_empty() {
        messages.push(text);
    }
}
