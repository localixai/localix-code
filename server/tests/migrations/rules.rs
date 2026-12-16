//! The rules of AGENTS.md, Migrations, "The files": names, timeouts and the transaction,
//! indexes, constraints. Each returns what breaks it, empty when the files keep it.

use crate::lexer::{Stmt, Tok};
use crate::source::{
    Migration, NO_TRANSACTION, alter_table_name, create_index, created_tables, entries, key,
    version,
};

/// No down files, and nothing in `adapter`'s directory but `.sql` migrations.
pub(crate) fn down_files(adapter: &str) -> Vec<String> {
    let list = entries(adapter).unwrap_or_else(|e| panic!("{e}"));
    list.iter()
        .filter_map(|(n, p)| {
            if n.ends_with(".down.sql") || n.ends_with(".up.sql") {
                Some(format!(
                    "{n}: a reversible migration; files only go forward"
                ))
            } else if std::path::Path::new(&n)
                .extension()
                .is_none_or(|x| x != "sql")
                || !p.is_file()
            {
                Some(format!("{n}: not a migration file"))
            } else {
                None
            }
        })
        .collect()
}

/// Whether `slug.sql` is lowercase words of letters and digits joined by `_`.
fn good_slug(rest: &str) -> bool {
    rest.strip_suffix(".sql").is_some_and(|slug| {
        slug.split('_').all(|w| {
            !w.is_empty()
                && w.chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        })
    })
}

/// `NNNN_<slug>.sql`, numbered from 0001 with no gap and no repeat.
pub(crate) fn numbering(files: &[Migration]) -> Vec<String> {
    let mut wrong: Vec<String> = files
        .iter()
        .filter(|m| {
            let (digits, rest) = m.file.split_once('_').unwrap_or(("", ""));
            digits.len() != 4 || !digits.chars().all(|c| c.is_ascii_digit()) || !good_slug(rest)
        })
        .map(|m| format!("{}: not NNNN_<slug>.sql", m.file))
        .collect();
    for (i, m) in files.iter().enumerate() {
        let want = u64::try_from(i).unwrap_or(u64::MAX).saturating_add(1);
        if version(&m.file) != Some(want) {
            wrong.push(format!("{}: expected number {want:04} here", m.file));
        }
    }
    wrong
}

/// Whether a timeout value is a duration above zero: `<n><unit>`, unit ms, s, min, h or none.
fn positive_duration(t: Option<&Tok>) -> bool {
    let text = match t {
        Some(Tok::Str(s) | Tok::Num(s)) => s.trim().to_ascii_lowercase(),
        Some(Tok::Word(_) | Tok::Quoted(_) | Tok::Sym(_)) | None => return false,
    };
    let digits: String = text.chars().take_while(char::is_ascii_digit).collect();
    let unit = text.get(digits.len()..).unwrap_or_default().trim();
    ["", "ms", "s", "min", "h"].contains(&unit) && digits.parse::<u64>().is_ok_and(|n| n > 0)
}

/// `SET LOCAL <param> = '<n><unit>'` (or `TO`): the parameter, when the value is above zero.
fn local_timeout(s: &Stmt) -> Option<String> {
    let param = s.kw(2);
    let ok = s.starts(&["set", "local"])
        && ["lock_timeout", "statement_timeout"].contains(&param.as_str())
        && (s.toks.get(3) == Some(&Tok::Sym('=')) || s.kw(3) == "to")
        && s.toks.len() == 5
        && positive_duration(s.toks.get(4));
    ok.then_some(param)
}

fn is_transaction_control(s: &Stmt) -> bool {
    let first = s.kw(0);
    [
        "begin",
        "commit",
        "end",
        "rollback",
        "abort",
        "savepoint",
        "release",
    ]
    .contains(&first.as_str())
        || s.starts(&["start", "transaction"])
}

/// A transactional file sets both timeouts first and leaves the transaction to the runner.
pub(crate) fn timeouts(files: &[Migration]) -> Vec<String> {
    let mut wrong = Vec::new();
    for m in files.iter().filter(|m| !m.no_tx) {
        let mut first: Vec<String> = m.stmts.iter().take(2).filter_map(local_timeout).collect();
        first.sort();
        if first != ["lock_timeout", "statement_timeout"] {
            wrong.push(format!(
                "{}: the first two statements must be SET LOCAL lock_timeout and SET LOCAL \
                 statement_timeout, each above zero",
                m.file
            ));
        }
        if m.stmts.iter().any(is_transaction_control) {
            wrong.push(format!(
                "{}: BEGIN, COMMIT or the like; the runner owns the transaction",
                m.file
            ));
        }
    }
    wrong
}

/// Whether a statement may be the one statement of a no-transaction file.
fn concurrent_index_statement(s: &Stmt) -> bool {
    create_index(s).is_some_and(|c| c.concurrently && !c.if_not_exists)
        || s.starts(&["drop", "index", "concurrently"])
        || (s.starts(&["reindex"]) && s.has(&["concurrently"]))
}

/// The index rules of one transactional file.
fn transactional_indexes(m: &Migration) -> Vec<String> {
    let mut wrong = Vec::new();
    for (i, s) in m.stmts.iter().enumerate() {
        if s.has(&["concurrently"]) {
            wrong.push(format!(
                "{}: CONCURRENTLY outside a no-transaction file",
                m.file
            ));
        } else if let Some(c) = create_index(s)
            && !created_tables(&m.stmts, Some(i)).contains(&key(&c.table))
        {
            wrong.push(format!(
                "{}: CREATE INDEX on {}, a table this file does not create, without CONCURRENTLY",
                m.file,
                key(&c.table)
            ));
        }
    }
    wrong
}

/// The rules of one no-transaction file: the exact directive and one concurrent index statement.
fn no_transaction_file(m: &Migration) -> Vec<String> {
    let mut wrong = Vec::new();
    if !m.exact_directive {
        wrong.push(format!(
            "{}: the first line must be exactly `{NO_TRANSACTION}`",
            m.file
        ));
    }
    match m.stmts.as_slice() {
        [one] if concurrent_index_statement(one) => {}
        [_] => wrong.push(format!(
            "{}: a no-transaction file holds only CREATE INDEX CONCURRENTLY (without IF NOT \
             EXISTS), DROP INDEX CONCURRENTLY or REINDEX … CONCURRENTLY",
            m.file
        )),
        _ => wrong.push(format!(
            "{}: a no-transaction file holds exactly one statement",
            m.file
        )),
    }
    wrong
}

/// An index on an existing table is built CONCURRENTLY, alone in a no-transaction file.
pub(crate) fn indexes(files: &[Migration]) -> Vec<String> {
    files
        .iter()
        .flat_map(|m| {
            if m.no_tx {
                no_transaction_file(m)
            } else {
                transactional_indexes(m)
            }
        })
        .collect()
}

/// The words of an `ALTER TABLE` action, lowercase.
fn action_words(action: &[Tok]) -> Vec<String> {
    action
        .iter()
        .map(|t| t.word().unwrap_or_default())
        .collect()
}

fn contains_seq(words: &[String], seq: &[&str]) -> bool {
    words
        .windows(seq.len())
        .any(|w| w.iter().zip(seq).all(|(a, b)| a == b))
}

/// What an `ADD` action of an `ALTER TABLE` on an existing table owes: a named `NOT VALID`
/// constraint (its name, to validate later), or the problem.
fn added_constraint(action: &[Tok]) -> Result<Option<String>, String> {
    let words = action_words(action);
    if words.first().map(String::as_str) != Some("add") {
        return Ok(None);
    }
    let kind_at = if words.get(1).map(String::as_str) == Some("constraint") {
        3
    } else {
        1
    };
    let kind = words.get(kind_at).cloned().unwrap_or_default();
    let named = kind_at == 3;
    if !(kind == "foreign" || kind == "check") {
        let inline = words.iter().any(|w| w == "references" || w == "check");
        return if inline && !named {
            Err("a column with an inline REFERENCES or CHECK; add the column, then the constraint NOT VALID".to_owned())
        } else {
            Ok(None)
        };
    }
    if !named {
        return Err(format!(
            "ADD {} without CONSTRAINT <name>; name it to validate it later",
            kind.to_uppercase()
        ));
    }
    if !contains_seq(&words, &["not", "valid"]) {
        return Err(format!(
            "ADD CONSTRAINT {} without NOT VALID",
            words.get(2).cloned().unwrap_or_default()
        ));
    }
    Ok(words.get(2).cloned())
}

/// `ALTER TABLE <table> VALIDATE CONSTRAINT <name>` statements of a file: (table, name).
fn validations(m: &Migration) -> Vec<(String, String)> {
    m.stmts
        .iter()
        .filter_map(|s| {
            let (table, at) = alter_table_name(s)?;
            s.starts_at(at, &["validate", "constraint"])
                .then(|| (key(&table), s.kw(at + 2)))
        })
        .collect()
}

/// A foreign key or CHECK on an existing table: NOT VALID, then validated in a later file.
pub(crate) fn constraints(files: &[Migration]) -> Vec<String> {
    let mut wrong = Vec::new();
    for (n, m) in files.iter().enumerate() {
        let later: Vec<(String, String)> = files.iter().skip(n + 1).flat_map(validations).collect();
        for (i, s) in m.stmts.iter().enumerate() {
            let Some((table, at)) = alter_table_name(s) else {
                continue;
            };
            let table = key(&table);
            if created_tables(&m.stmts, Some(i)).contains(&table) {
                continue;
            }
            for action in s.items(at) {
                match added_constraint(&action) {
                    Err(why) => wrong.push(format!("{}: ALTER TABLE {table}: {why}", m.file)),
                    Ok(Some(name)) if !later.contains(&(table.clone(), name.clone())) => wrong
                        .push(format!(
                            "{}: {table}.{name} is never validated by a later file",
                            m.file
                        )),
                    Ok(_) => {}
                }
            }
        }
    }
    wrong
}
