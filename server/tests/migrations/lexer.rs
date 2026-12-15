//! A migration file read as Postgres reads it, enough for the rules: comments dropped, strings,
//! dollar-quoted bodies and quoted identifiers kept whole, statements split at `;`.

/// One token of a statement.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Tok {
    /// A keyword or an unquoted identifier, as written.
    Word(String),
    /// A double-quoted identifier.
    Quoted(String),
    /// A string literal or a dollar-quoted body, its contents.
    Str(String),
    /// A number.
    Num(String),
    /// Any other character.
    Sym(char),
}

impl Tok {
    /// The word in lowercase, or nothing.
    pub(crate) fn word(&self) -> Option<String> {
        match self {
            Self::Word(x) => Some(x.to_ascii_lowercase()),
            Self::Quoted(_) | Self::Str(_) | Self::Num(_) | Self::Sym(_) => None,
        }
    }
}

/// One statement: its tokens.
#[derive(Clone, Debug, Default)]
pub(crate) struct Stmt {
    pub(crate) toks: Vec<Tok>,
}

impl Stmt {
    /// The lowercase word at `i`, or an empty string.
    pub(crate) fn kw(&self, i: usize) -> String {
        self.toks.get(i).and_then(Tok::word).unwrap_or_default()
    }

    /// Whether these words come in order from `i`.
    pub(crate) fn starts_at(&self, i: usize, words: &[&str]) -> bool {
        words.iter().enumerate().all(|(j, w)| self.kw(i + j) == *w)
    }

    /// Whether the statement begins with these words.
    pub(crate) fn starts(&self, words: &[&str]) -> bool {
        self.starts_at(0, words)
    }

    /// Whether these words follow each other somewhere in the statement.
    pub(crate) fn has(&self, words: &[&str]) -> bool {
        (0..self.toks.len()).any(|i| self.starts_at(i, words))
    }

    /// From `i`: each group of words given, skipped when it comes there (`if not exists`, `only`).
    pub(crate) fn skip(&self, mut i: usize, words: &[&[&str]]) -> usize {
        for group in words {
            if self.starts_at(i, group) {
                i += group.len();
            }
        }
        i
    }

    /// A dotted name starting at `i` (`identity.accounts`): its parts as written, and the index
    /// after it.
    pub(crate) fn name_at(&self, i: usize) -> (Vec<String>, usize) {
        let mut parts = Vec::new();
        let mut at = i;
        while let Some(Tok::Word(w) | Tok::Quoted(w)) = self.toks.get(at) {
            parts.push(w.clone());
            at += 1;
            if self.toks.get(at) != Some(&Tok::Sym('.')) {
                break;
            }
            at += 1;
        }
        (parts, at)
    }

    /// The tokens from `i`, split at the commas outside parentheses.
    pub(crate) fn items(&self, i: usize) -> Vec<Vec<Tok>> {
        let mut out = vec![Vec::new()];
        let mut depth = 0_i32;
        for t in self.toks.iter().skip(i) {
            depth += match t {
                Tok::Sym('(') => 1,
                Tok::Sym(')') => -1,
                Tok::Word(_) | Tok::Quoted(_) | Tok::Str(_) | Tok::Num(_) | Tok::Sym(_) => 0,
            };
            if depth == 0 && *t == Tok::Sym(',') {
                out.push(Vec::new());
            } else if let Some(last) = out.last_mut() {
                last.push(t.clone());
            }
        }
        out
    }
}

/// The text of a quoted run starting at `at` (on the opening `quote`), with a doubled quote as
/// one, and the index after its closing quote.
fn quoted(chars: &[char], at: usize, quote: char) -> (String, usize) {
    let mut s = String::new();
    let mut i = at + 1;
    while i < chars.len() {
        if chars[i] == quote && chars.get(i + 1) == Some(&quote) {
            s.push(quote);
            i += 2;
        } else if chars[i] == quote {
            return (s, i + 1);
        } else {
            s.push(chars[i]);
            i += 1;
        }
    }
    (s, i)
}

/// A dollar-quoted body starting at `at` (`$tag$…$tag$`), or nothing when `$` starts no tag.
fn dollar(chars: &[char], at: usize) -> Option<(String, usize)> {
    let tag_end =
        (at + 1..chars.len()).find(|&j| !(chars[j].is_alphanumeric() || chars[j] == '_'))?;
    if chars[tag_end] != '$' || chars.get(at + 1).is_some_and(char::is_ascii_digit) {
        return None;
    }
    let tag: String = chars[at..=tag_end].iter().collect();
    let text: String = chars[tag_end + 1..].iter().collect();
    let close = text.find(&tag)?;
    let body = text.get(..close)?.to_owned();
    Some((
        body,
        tag_end + 1 + text.get(..close + tag.len())?.chars().count(),
    ))
}

/// Where a comment starting at `i` ends, or nothing when none starts there.
fn comment_end(chars: &[char], i: usize) -> Option<usize> {
    match (chars[i], chars.get(i + 1)) {
        ('-', Some('-')) => Some(
            (i..chars.len())
                .find(|&j| chars[j] == '\n')
                .unwrap_or(chars.len()),
        ),
        ('/', Some('*')) => {
            let mut depth = 0_usize;
            let mut j = i;
            while j + 1 < chars.len() {
                match (chars[j], chars[j + 1]) {
                    ('/', '*') => depth += 1,
                    ('*', '/') => depth -= 1,
                    _ => {}
                }
                j += if matches!((chars[j], chars[j + 1]), ('/', '*') | ('*', '/')) {
                    2
                } else {
                    1
                };
                if depth == 0 {
                    return Some(j);
                }
            }
            Some(chars.len())
        }
        _ => None,
    }
}

/// A run of characters from `i` while `keep` holds, and where it ends.
fn run(chars: &[char], i: usize, keep: impl Fn(char) -> bool) -> (String, usize) {
    let end = (i..chars.len())
        .find(|&j| !keep(chars[j]))
        .unwrap_or(chars.len());
    (chars[i..end].iter().collect(), end)
}

/// The next token at `i` (after whitespace and comments are skipped by the caller).
fn token(chars: &[char], i: usize) -> (Tok, usize) {
    let c = chars[i];
    if c == '\'' {
        let (s, end) = quoted(chars, i, '\'');
        return (Tok::Str(s), end);
    }
    if c == '"' {
        let (s, end) = quoted(chars, i, '"');
        return (Tok::Quoted(s), end);
    }
    if c == '$'
        && let Some((body, end)) = dollar(chars, i)
    {
        return (Tok::Str(body), end);
    }
    if c.is_alphabetic() || c == '_' {
        let (w, end) = run(chars, i, |x| x.is_alphanumeric() || x == '_' || x == '$');
        return (Tok::Word(w), end);
    }
    if c.is_ascii_digit() {
        let (n, end) = run(chars, i, |x| x.is_ascii_digit() || x == '.');
        return (Tok::Num(n), end);
    }
    (Tok::Sym(c), i + 1)
}

/// The statements of a file, in order; an empty statement (`;;`) is dropped.
pub(crate) fn statements(sql: &str) -> Vec<Stmt> {
    let chars: Vec<char> = sql.chars().collect();
    let mut out = vec![Stmt::default()];
    let mut i = 0;
    while i < chars.len() {
        if chars[i].is_whitespace() {
            i += 1;
        } else if let Some(end) = comment_end(&chars, i) {
            i = end;
        } else {
            let (tok, end) = token(&chars, i);
            i = end;
            match (tok, out.last_mut()) {
                (Tok::Sym(';'), _) => out.push(Stmt::default()),
                (t, Some(last)) => last.toks.push(t),
                (_, None) => {}
            }
        }
    }
    out.retain(|s| !s.toks.is_empty());
    out
}
