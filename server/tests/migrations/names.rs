//! The naming scheme of AGENTS.md, Migrations: lowercase unquoted identifiers, tables and
//! indexes named with their schema, `<table>_<what>_idx` and `_key` indexes, and constraints
//! named `<table>_<what>_<kind>`.

use crate::lexer::{Stmt, Tok};
use crate::source::{Migration, alter_table_name, create_index, create_table_name, lower_ident};

/// The suffix a named constraint takes, by the word that starts its kind.
fn kind_suffix(kind: &str) -> Option<&'static str> {
    match kind {
        "primary" => Some("pkey"),
        "unique" => Some("key"),
        "foreign" | "references" => Some("fkey"),
        "check" => Some("check"),
        "exclude" => Some("excl"),
        "not" => Some("not_null"),
        _ => None,
    }
}

/// A schema-qualified name of lowercase parts, or the problem.
fn qualified(parts: &[String], what: &str) -> Option<String> {
    if parts.len() != 2 {
        Some(format!(
            "{what} `{}` is not named with its schema",
            parts.join(".")
        ))
    } else if !parts.iter().all(|p| lower_ident(p)) {
        Some(format!(
            "{what} `{}` is not lowercase snake_case",
            parts.join(".")
        ))
    } else {
        None
    }
}

/// Every `CONSTRAINT <name> <kind>` of a statement on `table` against `<table>_…_<kind>`.
fn constraint_names(s: &Stmt, table: &str) -> Vec<String> {
    (0..s.toks.len())
        .filter(|&i| s.kw(i) == "constraint")
        .filter_map(|i| {
            let name = s.kw(i + 1);
            let kind = s.kw(i + 2);
            let before = i.checked_sub(1).map_or_default(|p| s.kw(p));
            if ["validate", "drop", "rename"].contains(&before.as_str()) {
                return None;
            }
            let Some(suffix) = kind_suffix(&kind) else {
                return Some(format!("constraint `{name}`: unknown kind `{kind}`"));
            };
            let ok = lower_ident(&name)
                && name.starts_with(&format!("{table}_"))
                && name.ends_with(&format!("_{suffix}"));
            (!ok).then(|| format!("constraint `{name}` is not `{table}_<what>_{suffix}`"))
        })
        .collect()
}

/// The column names of a `CREATE TABLE` body: the first word of each item that is no constraint.
fn column_names(s: &Stmt, after_name: usize) -> Vec<String> {
    let body_start = after_name + 1;
    s.items(body_start)
        .into_iter()
        .filter_map(|item| match item.first() {
            Some(Tok::Word(w)) => Some(w.clone()),
            Some(Tok::Quoted(_) | Tok::Str(_) | Tok::Num(_) | Tok::Sym(_)) | None => None,
        })
        .filter(|w| {
            ![
                "constraint",
                "primary",
                "unique",
                "foreign",
                "check",
                "exclude",
                "like",
            ]
            .contains(&w.to_ascii_lowercase().as_str())
        })
        .filter(|w| !lower_ident(w))
        .map(|w| format!("column `{w}` is not lowercase snake_case"))
        .collect()
}

/// The table name without its schema, lowercase.
fn bare(parts: &[String]) -> String {
    parts
        .last()
        .cloned()
        .unwrap_or_default()
        .to_ascii_lowercase()
}

fn create_table(s: &Stmt) -> Vec<String> {
    let Some((parts, at)) = create_table_name(s) else {
        return Vec::new();
    };
    let mut wrong: Vec<String> = qualified(&parts, "table").into_iter().collect();
    wrong.extend(column_names(s, at));
    wrong.extend(constraint_names(s, &bare(&parts)));
    wrong
}

fn alter_table(s: &Stmt) -> Vec<String> {
    let Some((parts, _)) = alter_table_name(s) else {
        return Vec::new();
    };
    let mut wrong: Vec<String> = qualified(&parts, "table").into_iter().collect();
    wrong.extend(constraint_names(s, &bare(&parts)));
    if s.has(&["add", "column"]) {
        let at = (0..s.toks.len())
            .find(|&i| s.starts_at(i, &["add", "column"]))
            .unwrap_or(0)
            + 2;
        let at = s.skip(at, &[&["if", "not", "exists"]]);
        if let Some(Tok::Word(w)) = s.toks.get(at)
            && !lower_ident(w)
        {
            wrong.push(format!("column `{w}` is not lowercase snake_case"));
        }
    }
    wrong
}

fn index(s: &Stmt) -> Vec<String> {
    let Some(c) = create_index(s) else {
        return Vec::new();
    };
    let mut wrong: Vec<String> = qualified(&c.table, "the table of an index")
        .into_iter()
        .collect();
    let table = bare(&c.table);
    let suffix = if c.unique { "key" } else { "idx" };
    match c.name {
        None => wrong.push(format!("an index on `{table}` without a name")),
        Some(n)
            if !(lower_ident(&n)
                && n.starts_with(&format!("{table}_"))
                && n.ends_with(&format!("_{suffix}"))) =>
        {
            wrong.push(format!("index `{n}` is not `{table}_<what>_{suffix}`"));
        }
        Some(_) => {}
    }
    wrong
}

fn drops(s: &Stmt) -> Vec<String> {
    let what = if s.starts(&["drop", "table"]) {
        "table"
    } else if s.starts(&["drop", "index"]) {
        "index"
    } else {
        return Vec::new();
    };
    let at = s.skip(2, &[&["concurrently"], &["if", "exists"]]);
    qualified(&s.name_at(at).0, what).into_iter().collect()
}

fn schema(s: &Stmt) -> Vec<String> {
    if !s.starts(&["create", "schema"]) {
        return Vec::new();
    }
    let at = s.skip(2, &[&["if", "not", "exists"]]);
    match s.toks.get(at) {
        Some(Tok::Word(w)) if lower_ident(w) => Vec::new(),
        other => vec![format!("schema `{other:?}` is not lowercase snake_case")],
    }
}

/// Every name of every statement of the files against the scheme.
pub(crate) fn naming(files: &[Migration]) -> Vec<String> {
    let mut wrong = Vec::new();
    for m in files {
        for s in &m.stmts {
            if s.toks.iter().any(|t| matches!(t, Tok::Quoted(_))) {
                wrong.push(format!("{}: a double-quoted identifier", m.file));
            }
            let found = [
                create_table(s),
                alter_table(s),
                index(s),
                drops(s),
                schema(s),
            ]
            .concat();
            wrong.extend(found.into_iter().map(|w| format!("{}: {w}", m.file)));
        }
    }
    wrong
}
