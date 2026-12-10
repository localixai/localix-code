//! A command line as the stand-in's small shell reads it: steps split at `;`, `&&` and line
//! ends outside quotes, a `while read V; do …; done` kept whole, and each step's words, quotes
//! taken off and `$name` read from the variables. Enough of a shell for what tests type.

use std::collections::HashMap;

/// One step of a line.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Step {
    /// A command, as written (its words are read when it runs, with the variables of then).
    Run(String),
    /// `while read name; do body; done`: each line read runs `body` with `name` set.
    Loop { name: String, body: Vec<Self> },
}

/// The steps of `line`.
pub(super) fn steps(line: &str) -> Vec<Step> {
    let mut pieces = split(line).into_iter();
    let mut steps = vec![];
    while let Some(piece) = pieces.next() {
        let Some(name) = piece.strip_prefix("while read ") else {
            steps.push(Step::Run(piece));
            continue;
        };
        let mut body = vec![];
        for inner in pieces.by_ref() {
            if inner == "done" {
                break;
            }
            let inner = inner.strip_prefix("do ").unwrap_or(&inner).to_owned();
            body.push(Step::Run(inner));
        }
        steps.push(Step::Loop {
            name: name.trim().to_owned(),
            body,
        });
    }
    steps
}

/// `line` cut at `;`, `&&`, `&` and line ends outside quotes, each piece trimmed, empty ones
/// out; a piece cut at `&` keeps it, as it runs in the background.
fn split(line: &str) -> Vec<String> {
    let (mut pieces, mut piece, mut quote) = (vec![], String::new(), None);
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match (quote, c) {
            (Some(open), _) if c == open => quote = None,
            (None, '\'' | '"') => quote = Some(c),
            (None, ';' | '\n') => pieces.push(std::mem::take(&mut piece)),
            (None, '&') if chars.peek() == Some(&'&') => {
                chars.next();
                pieces.push(std::mem::take(&mut piece));
                continue;
            }
            (None, '&') => {
                piece = format!("{} &", piece.trim_end());
                pieces.push(std::mem::take(&mut piece));
                continue;
            }
            _ => {}
        }
        if quote.is_some() || !matches!(c, ';' | '\n') {
            piece.push(c);
        }
    }
    pieces.push(piece);
    (pieces.into_iter())
        .map(|piece| piece.trim().to_owned())
        .filter(|piece| !piece.is_empty())
        .collect()
}

/// The words of `step`: quotes off, `$name` (and `$?`, `$!`) read from `vars` outside single
/// quotes.
pub(super) fn words(step: &str, vars: &HashMap<String, String>) -> Vec<String> {
    let (mut words, mut word, mut quote, mut started) = (vec![], String::new(), None, false);
    let mut chars = step.chars().peekable();
    while let Some(c) = chars.next() {
        match (quote, c) {
            (Some(open), _) if c == open => quote = None,
            (None, '\'' | '"') => (quote, started) = (Some(c), true),
            (None, ' ' | '\t') => {
                if started || !word.is_empty() {
                    words.push(std::mem::take(&mut word));
                }
                started = false;
            }
            (None | Some('"'), '$') => {
                let mut name = String::new();
                while let Some(&next) = chars.peek() {
                    let special = name.is_empty() && matches!(next, '?' | '!');
                    if !(special || next.is_ascii_alphanumeric() || next == '_') {
                        break;
                    }
                    name.push(next);
                    chars.next();
                    if special {
                        break;
                    }
                }
                word.push_str(vars.get(&name).map_or("", String::as_str));
            }
            _ => word.push(c),
        }
    }
    if started || !word.is_empty() {
        words.push(word);
    }
    words
}

/// What `printf` prints of `format` and its `args`: `\n`, `\t` and `\\` read, each `%s` and
/// `%d` the next argument.
pub(super) fn printf(format: &str, args: &[String]) -> String {
    let (mut out, mut args) = (String::new(), args.iter());
    let mut chars = format.chars();
    while let Some(c) = chars.next() {
        match (c, chars.clone().next()) {
            ('\\', Some(next)) => {
                chars.next();
                out.push(match next {
                    'n' => '\n',
                    't' => '\t',
                    'r' => '\r',
                    other => other,
                });
            }
            ('%', Some('s' | 'd')) => {
                chars.next();
                out.push_str(args.next().map_or("", String::as_str));
            }
            _ => out.push(c),
        }
    }
    out
}

#[cfg(test)]
#[path = "words_tests.rs"]
mod tests;
