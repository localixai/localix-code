//! Spans inside one line of prose: `` `code` ``, `**bold**` and `__bold__`, `*italic*` and
//! `_italic_`, and `[words](https://…)`. A span is drawn only when it closes in the same line,
//! and its inside is drawn on its own, so every tag written is closed. A marker inside a word
//! (`snake_case`, `2*3`) is text. Anything not a span is escaped.

use crate::markdown::escape_into;

/// The line's characters drawn as Telegram's HTML, appended to `out`.
pub(crate) fn spans(line: &[char], out: &mut String) {
    let mut at = 0;
    while let Some(&c) = line.get(at) {
        let taken = match c {
            '`' => code(line, at, out),
            '*' | '_' => strong(line, at, c, out).or_else(|| italic(line, at, c, out)),
            '[' => link(line, at, out),
            _ => None,
        };
        if let Some(next) = taken {
            at = next;
        } else {
            escape_char(c, out);
            at += 1;
        }
    }
}

fn escape_char(c: char, out: &mut String) {
    let mut buffer = [0; 4];
    escape_into(c.encode_utf8(&mut buffer), out);
}

fn escape_chars(chars: &[char], out: &mut String) {
    for c in chars {
        escape_char(*c, out);
    }
}

/// Where `needle` next starts in `line`, at or after `from`.
fn find(line: &[char], from: usize, needle: &[char]) -> Option<usize> {
    let tail = line.get(from..)?;
    tail.windows(needle.len())
        .position(|window| window == needle)
        .map(|found| found + from)
}

/// Whether the character at `at` is a letter or a digit (a marker beside one is inside a word).
fn wordy(line: &[char], at: Option<usize>) -> bool {
    at.and_then(|at| line.get(at))
        .is_some_and(|c| c.is_alphanumeric())
}

fn blank(line: &[char], at: usize) -> bool {
    line.get(at).is_none_or(|c| c.is_whitespace())
}

/// `` `code` ``: its inside escaped and nothing else.
fn code(line: &[char], at: usize, out: &mut String) -> Option<usize> {
    let close = find(line, at + 1, &['`'])?;
    let inside = line
        .get(at + 1..close)
        .filter(|inside| !inside.is_empty())?;
    out.push_str("<code>");
    escape_chars(inside, out);
    out.push_str("</code>");
    Some(close + 1)
}

/// `**bold**` or `__bold__`.
fn strong(line: &[char], at: usize, marker: char, out: &mut String) -> Option<usize> {
    let pair = [marker, marker];
    if line.get(at..at + 2)? != pair || blank(line, at + 2) {
        return None;
    }
    let close = find(line, at + 2, &pair)?;
    let inside = line
        .get(at + 2..close)
        .filter(|inside| !inside.is_empty())?;
    if inside.last().is_some_and(|c| c.is_whitespace()) {
        return None;
    }
    out.push_str("<b>");
    spans(inside, out);
    out.push_str("</b>");
    Some(close + 2)
}

/// `*italic*` or `_italic_`, opened and closed at a word's edge only.
fn italic(line: &[char], at: usize, marker: char, out: &mut String) -> Option<usize> {
    if wordy(line, at.checked_sub(1)) || blank(line, at + 1) {
        return None;
    }
    let mut from = at + 1;
    let close = loop {
        let close = find(line, from, &[marker])?;
        let edge = !blank(line, close - 1) && !wordy(line, Some(close + 1));
        let doubled = line.get(close + 1) == Some(&marker);
        if edge && !doubled {
            break close;
        }
        from = close + 1;
    };
    let inside = line
        .get(at + 1..close)
        .filter(|inside| !inside.is_empty())?;
    out.push_str("<i>");
    spans(inside, out);
    out.push_str("</i>");
    Some(close + 1)
}

/// `[words](url)` for an `http` or `https` address with no space in it; the words are plain.
fn link(line: &[char], at: usize, out: &mut String) -> Option<usize> {
    let middle = find(line, at + 1, &[']', '('])?;
    let close = find(line, middle + 2, &[')'])?;
    let words = line.get(at + 1..middle).filter(|words| !words.is_empty())?;
    let url: String = line.get(middle + 2..close)?.iter().collect();
    let web = url.starts_with("https://") || url.starts_with("http://");
    if !web || url.chars().any(|c| c.is_whitespace() || c == '"') {
        return None;
    }
    out.push_str("<a href=\"");
    escape_into(&url, out);
    out.push_str("\">");
    escape_chars(words, out);
    out.push_str("</a>");
    Some(close + 1)
}
