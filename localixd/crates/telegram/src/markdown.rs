//! The Markdown agents write, the small part Telegram can show, printed as Telegram's HTML: bold,
//! italic, inline code, fenced code with its language, links and headings (drawn bold); every
//! other character is text, with `<`, `>` and `&` escaped. Each line is printed on its own, and
//! every span closes inside the line it opens in, so the HTML is balanced whatever the input.

/// A part of a message: prose, or a fenced code block.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Block<'a> {
    /// Lines outside a fence, with their line breaks.
    Text(&'a str),
    /// A fenced block: its language, when it names a usable one, and its lines.
    Code {
        /// The info string's first word, kept only when it is a language name.
        lang: Option<&'a str>,
        /// The lines between the fences, without the last line break.
        body: &'a str,
    },
}

/// The longest language name kept on a code block.
const LANG_MOST: usize = 32;

/// The fence a line opens or closes: its marker character, and the info string after it.
fn fence(line: &str) -> Option<(char, &str)> {
    let indent = line.len() - line.trim_start_matches(' ').len();
    let rest = line.trim_start_matches(' ');
    let marker = rest.chars().next().filter(|c| *c == '`' || *c == '~')?;
    let run = rest.len() - rest.trim_start_matches(marker).len();
    (indent <= 3 && run >= 3).then(|| (marker, rest.trim_start_matches(marker).trim()))
}

/// A language name Telegram can carry in a class: letters, digits and `+ - # . _`.
fn language(info: &str) -> Option<&str> {
    let word = info.split_whitespace().next()?;
    let fits = word.len() <= LANG_MOST
        && word
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '#' | '.' | '_'));
    fits.then_some(word)
}

/// `source` cut into prose and code blocks, in order. A fence left open runs to the end.
pub(crate) fn blocks(source: &str) -> Vec<Block<'_>> {
    let mut found = Vec::new();
    let mut text_from = 0;
    let mut open: Option<(char, Option<&str>, usize)> = None;
    let mut at = 0;
    for line in source.split_inclusive('\n') {
        let next = at + line.len();
        let bare = line.trim_end_matches(['\n', '\r']);
        match (open, fence(bare)) {
            (None, Some((marker, info))) => {
                if let Some(text) = source.get(text_from..at).filter(|text| !text.is_empty()) {
                    found.push(Block::Text(text));
                }
                open = Some((marker, language(info), next));
            }
            (Some((marker, lang, from)), Some((closing, ""))) if closing == marker => {
                let body = source.get(from..at).unwrap_or_default();
                found.push(Block::Code {
                    lang,
                    body: body.strip_suffix('\n').unwrap_or(body),
                });
                open = None;
                text_from = next;
            }
            (None | Some(_), _) => {}
        }
        at = next;
    }
    match open {
        Some((_, lang, from)) => found.push(Block::Code {
            lang,
            body: source.get(from..).unwrap_or_default(),
        }),
        None => {
            if let Some(text) = source.get(text_from..).filter(|text| !text.is_empty()) {
                found.push(Block::Text(text));
            }
        }
    }
    found
}

/// `text` with `<`, `>` and `&` written as entities, appended to `out`.
pub(crate) fn escape_into(text: &str, out: &mut String) {
    for c in text.chars() {
        match c {
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '&' => out.push_str("&amp;"),
            other => out.push(other),
        }
    }
}

/// `text` escaped for HTML.
#[must_use]
pub fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    escape_into(text, &mut out);
    out
}

/// A code block as Telegram's HTML.
pub(crate) fn code_html(lang: Option<&str>, body: &str, out: &mut String) {
    if let Some(lang) = lang {
        out.push_str("<pre><code class=\"language-");
        out.push_str(lang);
        out.push_str("\">");
        escape_into(body, out);
        out.push_str("</code></pre>");
    } else {
        out.push_str("<pre>");
        escape_into(body, out);
        out.push_str("</pre>");
    }
}

/// A code block as plain text: the fences kept, so it still reads as code.
pub(crate) fn code_plain(lang: Option<&str>, body: &str) -> String {
    format!("```{}\n{body}\n```\n", lang.unwrap_or_default())
}

/// Prose as Telegram's HTML, line by line.
pub(crate) fn text_html(text: &str, out: &mut String) {
    for line in text.split_inclusive('\n') {
        let (bare, end) = match line.strip_suffix('\n') {
            Some(bare) => (bare, "\n"),
            None => (line, ""),
        };
        let chars: Vec<char> = bare.chars().collect();
        match heading(&chars) {
            Some(title) => {
                out.push_str("<b>");
                crate::inline::spans(title, out);
                out.push_str("</b>");
            }
            None => crate::inline::spans(&chars, out),
        }
        out.push_str(end);
    }
}

/// A heading's words (`# Title` to `###### Title`), drawn bold since Telegram has no headings.
fn heading(line: &[char]) -> Option<&[char]> {
    let hashes = line.iter().take_while(|c| **c == '#').count();
    let rest = line.get(hashes..)?;
    let words = rest.strip_prefix(&[' '])?;
    ((1..=6).contains(&hashes) && words.iter().any(|c| !c.is_whitespace())).then_some(words)
}
