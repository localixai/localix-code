//! The store ports of AGENTS.md, Layers read from the application crates: every trait
//! named `*Store`, `*Log` or `SessionGate`, and whether each of its methods returns a boxed future,
//! written out or through an alias that is exactly one (like `UpstreamCall`).

use std::collections::BTreeSet;
use std::path::Path;

use crate::files::{name, read, working_files};

/// The crates whose store ports must be async.
const APPLICATIONS: &[&str] = &["relay-application", "session-application"];
/// Where the ports' boxed-future aliases may be defined.
const ALIAS_CRATES: &[&str] = &["relay-application", "session-application"];

/// A file's text without `//` comments.
fn without_comments(text: &str) -> String {
    let lines: Vec<&str> = text
        .lines()
        .map(|l| l.split_once("//").map_or(l, |(head, _)| head))
        .collect();
    lines.join("\n")
}

/// A type with no whitespace and no path to `Pin`, `Box` or `Future`.
fn squash(ty: &str) -> String {
    let mut s: String = ty.chars().filter(|c| !c.is_whitespace()).collect();
    for path in [
        "::core::",
        "::std::",
        "::alloc::",
        "core::pin::",
        "std::pin::",
        "alloc::boxed::",
        "std::boxed::",
        "core::future::",
        "std::future::",
    ] {
        s = s.replace(path, "");
    }
    s
}

fn is_boxed_future(ty: &str) -> bool {
    let t = squash(ty);
    t.starts_with("Pin<Box<dynFuture<Output=") && t.contains("+Send")
}

fn is_ident(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// The byte offsets where `word` starts as a whole word in `text`.
fn word_starts(text: &str, word: &str) -> Vec<usize> {
    text.match_indices(word)
        .filter(|(i, _)| {
            let before = text.get(..*i).and_then(|t| t.chars().next_back());
            !before.is_some_and(is_ident)
        })
        .map(|(i, _)| i)
        .collect()
}

/// The identifier at the start of `text`, after whitespace.
fn ident_at(text: &str) -> String {
    text.trim_start()
        .chars()
        .take_while(|c| is_ident(*c))
        .collect()
}

/// The names of type aliases that are exactly a boxed future.
fn future_aliases(texts: &[String]) -> BTreeSet<String> {
    let mut out = BTreeSet::new();
    for text in texts {
        for at in word_starts(text, "type ") {
            let rest = text.get(at + 5..).unwrap_or_default();
            let decl = rest.split(';').next().unwrap_or_default();
            if let Some((lhs, rhs)) = decl.split_once('=')
                && is_boxed_future(rhs)
            {
                out.insert(ident_at(lhs));
            }
        }
    }
    out
}

/// The text between the `{` at or after `from` and its matching `}`, and where it ends.
fn braced(text: &str, from: usize) -> Option<(String, usize)> {
    let open = from + text.get(from..)?.find('{')?;
    let mut depth = 0_usize;
    for (i, c) in text.get(open..)?.char_indices() {
        depth = match c {
            '{' => depth + 1,
            '}' => depth.saturating_sub(1),
            _ => depth,
        };
        if depth == 0 {
            return Some((text.get(open + 1..open + i)?.to_owned(), open + i + 1));
        }
    }
    None
}

/// Whether a trait is a storage port by its name (AGENTS.md, Layers).
fn is_store_port(trait_name: &str) -> bool {
    trait_name.ends_with("Store") || trait_name.ends_with("Log") || trait_name == "SessionGate"
}

/// The storage port traits of a text: (name, body).
fn ports_in(text: &str) -> Vec<(String, String)> {
    word_starts(text, "trait ")
        .into_iter()
        .filter_map(|at| {
            let trait_name = ident_at(text.get(at + 6..)?);
            let (body, _) = braced(text, at)?;
            is_store_port(&trait_name).then_some((trait_name, body))
        })
        .collect()
}

/// After the parameters of a signature: the return type, if any.
fn return_type(sig: &str) -> Option<String> {
    let open = sig.find('(')?;
    let mut depth = 0_usize;
    let close = sig.get(open..)?.char_indices().find_map(|(i, c)| {
        depth = match c {
            '(' => depth + 1,
            ')' => depth.saturating_sub(1),
            _ => depth,
        };
        (depth == 0).then_some(open + i)
    })?;
    let rest = sig.get(close + 1..)?;
    let (_, ty) = rest.split_once("->")?;
    Some(ty.split(" where ").next().unwrap_or(ty).trim().to_owned())
}

/// The methods of a trait body: (name, signature), skipping default bodies.
fn methods(body: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut pos = 0;
    while let Some(at) = word_starts(body, "fn ").into_iter().find(|i| *i >= pos) {
        let rest = body.get(at..).unwrap_or_default();
        let end = rest.find([';', '{']).unwrap_or(rest.len());
        let sig = rest.get(..end).unwrap_or_default();
        out.push((ident_at(rest.get(3..).unwrap_or_default()), sig.to_owned()));
        pos = match rest.get(end..end + 1) {
            Some("{") => braced(body, at + end).map_or(body.len(), |(_, after)| after),
            _ => at + end + 1,
        };
    }
    out
}

fn returns_future(sig: &str, aliases: &BTreeSet<String>) -> bool {
    return_type(sig).is_some_and(|ty| {
        let t = squash(&ty);
        is_boxed_future(&ty)
            || aliases
                .iter()
                .any(|a| t == *a || t.starts_with(&format!("{a}<")))
    })
}

/// LS-CORE-2: every method of every storage port returns a boxed future.
pub(crate) fn ports_not_async(root: &Path) -> Vec<String> {
    let texts: Vec<String> = ALIAS_CRATES
        .iter()
        .flat_map(|c| working_files(&root.join("crates").join(c).join("src")))
        .map(|p| without_comments(&read(&p)))
        .collect();
    let aliases = future_aliases(&texts);
    let mut wrong = Vec::new();
    for app in APPLICATIONS {
        let mut found = 0;
        for p in working_files(&root.join("crates").join(app).join("src")) {
            for (port, body) in ports_in(&without_comments(&read(&p))) {
                found += 1;
                wrong.extend(
                    methods(&body)
                        .into_iter()
                        .filter(|(_, sig)| !returns_future(sig, &aliases))
                        .map(|(m, _)| format!("{}: {port}::{m} returns no boxed future", name(&p))),
                );
            }
        }
        if found == 0 {
            wrong.push(format!(
                "crates/{app}: no store port (a trait named *Store, *Log or SessionGate)"
            ));
        }
    }
    wrong
}
