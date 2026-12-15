//! No SQL of the service reads the database's clock (AGENTS.md, Migrations, "Time"): the
//! migration files, and the string literals and `.sql` files of `crates/relay-postgres/src`.

use std::path::{Path, PathBuf};

use crate::lexer::{Tok, statements};
use crate::source::{Migration, root};

/// Functions and keywords that read the database's clock.
const CLOCK: &[&str] = &[
    "current_timestamp",
    "current_date",
    "current_time",
    "localtime",
    "localtimestamp",
    "clock_timestamp",
    "statement_timestamp",
    "transaction_timestamp",
    "timeofday",
];
/// Literals Postgres reads as the current time.
const CLOCK_LITERALS: &[&str] = &["now", "today", "tomorrow", "yesterday"];
/// The adapter's sources.
const SOURCES: &str = "crates/relay-postgres/src";

/// What in a piece of SQL reads the clock.
fn clock_reads(sql: &str) -> Vec<String> {
    let toks: Vec<Tok> = statements(sql).into_iter().flat_map(|s| s.toks).collect();
    let mut found = Vec::new();
    for (i, t) in toks.iter().enumerate() {
        match t {
            Tok::Word(w) if CLOCK.contains(&w.to_ascii_lowercase().as_str()) => {
                found.push(w.clone());
            }
            Tok::Word(w)
                if w.eq_ignore_ascii_case("now") && toks.get(i + 1) == Some(&Tok::Sym('(')) =>
            {
                found.push("now()".to_owned());
            }
            Tok::Str(s) if CLOCK_LITERALS.contains(&s.trim().to_ascii_lowercase().as_str()) => {
                found.push(format!("'{s}'"));
            }
            Tok::Word(_) | Tok::Quoted(_) | Tok::Str(_) | Tok::Num(_) | Tok::Sym(_) => {}
        }
    }
    found
}

/// The string literals of a Rust source: `"…"` with its escapes, `r"…"` and `r#"…"#`; comments
/// and character literals skipped.
fn rust_strings(text: &str) -> Vec<String> {
    let chars: Vec<char> = text.chars().collect();
    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        i = match (chars[i], chars.get(i + 1)) {
            ('/', Some('/')) => (i..chars.len())
                .find(|&j| chars[j] == '\n')
                .unwrap_or(chars.len()),
            ('\'', _) => char_literal_end(&chars, i),
            ('r', Some('"' | '#'))
                if i == 0 || !(chars[i - 1].is_alphanumeric() || chars[i - 1] == '_') =>
            {
                raw_string(&chars, i, &mut out)
            }
            ('"', _) => plain_string(&chars, i, &mut out),
            _ => i + 1,
        };
    }
    out
}

/// After a character literal (`'x'`, `'\n'`) or a lifetime (`'a`) starting at `i`.
fn char_literal_end(chars: &[char], i: usize) -> usize {
    match (chars.get(i + 1), chars.get(i + 2), chars.get(i + 3)) {
        (Some('\\'), _, _) => (i + 2..chars.len())
            .find(|&j| chars[j] == '\'')
            .map_or(chars.len(), |j| j + 1),
        (Some(_), Some('\''), _) => i + 3,
        _ => i + 1,
    }
}

fn plain_string(chars: &[char], i: usize, out: &mut Vec<String>) -> usize {
    let mut s = String::new();
    let mut j = i + 1;
    while j < chars.len() && chars[j] != '"' {
        if chars[j] == '\\' {
            j += 1;
        }
        if let Some(c) = chars.get(j) {
            s.push(*c);
        }
        j += 1;
    }
    out.push(s);
    j + 1
}

fn raw_string(chars: &[char], i: usize, out: &mut Vec<String>) -> usize {
    let hashes = (i + 1..chars.len())
        .take_while(|&j| chars[j] == '#')
        .count();
    let open = i + 1 + hashes;
    if chars.get(open) != Some(&'"') {
        return i + 1;
    }
    let close: String = std::iter::once('"')
        .chain(std::iter::repeat_n('#', hashes))
        .collect();
    let rest: String = chars[open + 1..].iter().collect();
    let end = rest.find(&close).unwrap_or(rest.len());
    out.push(rest.get(..end).unwrap_or_default().to_owned());
    open + 1 + rest.get(..end).unwrap_or_default().chars().count() + 1 + hashes
}

fn files_under(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&d) else {
            continue;
        };
        for p in entries.filter_map(Result::ok).map(|e| e.path()) {
            if p.is_dir() {
                stack.push(p);
            } else {
                out.push(p);
            }
        }
    }
    out.sort();
    out
}

/// The SQL of the adapter's sources: (file, SQL) for every string literal and `.sql` file.
fn adapter_sql() -> Vec<(String, String)> {
    let base = root();
    let mut out = Vec::new();
    for p in files_under(&base.join(SOURCES)) {
        let file = p.strip_prefix(&base).unwrap_or(&p).display().to_string();
        let text = std::fs::read_to_string(&p).unwrap_or_default();
        if Path::new(&file).extension().is_some_and(|x| x == "sql") {
            out.push((file, text));
        } else if Path::new(&file).extension().is_some_and(|x| x == "rs")
            && !file.ends_with("_tests.rs")
        {
            out.extend(rust_strings(&text).into_iter().map(|s| (file.clone(), s)));
        }
    }
    out
}

/// Every place a migration or the adapter reads the database's clock.
pub(crate) fn database_time(files: &[Migration]) -> Vec<String> {
    let mut wrong: Vec<String> = files
        .iter()
        .flat_map(|m| {
            let text = String::from_utf8_lossy(&m.bytes).into_owned();
            clock_reads(&text)
                .into_iter()
                .map(|w| format!("{}: {w}", m.file))
                .collect::<Vec<_>>()
        })
        .collect();
    for (file, sql) in adapter_sql() {
        wrong.extend(
            clock_reads(&sql)
                .into_iter()
                .map(|w| format!("{file}: {w}")),
        );
    }
    wrong
}
