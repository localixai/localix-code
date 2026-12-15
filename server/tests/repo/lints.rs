//! The lint policy as the rules read it (LS-RS-1, LS-RS-2, LS-GATE-5): the workspace's lint table
//! in the root `Cargo.toml`, the one `clippy.toml`, and each crate taking both.

use std::path::Path;

use crate::files::{name, read, walk};

use toml::{Table, Value};

/// The rustc lints the workspace denies at least (`unsafe_code` is forbidden).
pub(crate) const RUST_LINTS: &[&str] = &[
    "unsafe_code",
    "missing_docs",
    "unreachable_pub",
    "unused_qualifications",
];

/// The clippy lints the workspace denies at least: the template's set.
pub(crate) const CLIPPY_LINTS: &[&str] = &[
    "unwrap_used",
    "expect_used",
    "panic",
    "unreachable",
    "todo",
    "unimplemented",
    "indexing_slicing",
    "string_slice",
    "cast_possible_truncation",
    "cast_sign_loss",
    "cast_possible_wrap",
    "map_err_ignore",
    "unwrap_in_result",
    "unused_result_ok",
    "dbg_macro",
    "print_stdout",
    "print_stderr",
    "exit",
    "mem_forget",
    "disallowed_methods",
    "disallowed_types",
    "too_many_lines",
    "cognitive_complexity",
    "wildcard_enum_match_arm",
    "match_wildcard_for_single_variants",
    "wildcard_imports",
    "fn_params_excessive_bools",
    "struct_excessive_bools",
    "option_option",
    "allow_attributes",
    "allow_attributes_without_reason",
    "clone_on_ref_ptr",
    "redundant_clone",
    "unused_self",
    "unnecessary_wraps",
    "needless_collect",
    "format_push_string",
    "or_fun_call",
    "return_self_not_must_use",
];

/// The template's `disallowed-methods` of `clippy.toml`.
pub(crate) const BANNED_METHODS: &[&str] = &[
    "std::process::exit",
    "std::env::var",
    "std::env::set_var",
    "std::thread::spawn",
    "std::thread::sleep",
    "std::time::Instant::now",
    "std::time::SystemTime::now",
];

/// The template's `disallowed-types` of `clippy.toml`.
pub(crate) const BANNED_TYPES: &[&str] = &[
    "std::cell::RefCell",
    "std::cell::Cell",
    "std::rc::Rc",
    "std::collections::HashMap",
    "std::collections::HashSet",
];

/// A TOML file as a table; a file that does not parse is an error naming it.
pub(crate) fn table(path: &Path) -> Result<Table, String> {
    let text = std::fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
    text.parse::<Table>()
        .map_err(|e| format!("{}: {e}", path.display()))
}

fn at<'a>(t: &'a Table, keys: &[&str]) -> Option<&'a Value> {
    let (first, rest) = keys.split_first()?;
    rest.iter()
        .try_fold(t.get(*first)?, |v, k| v.as_table()?.get(*k))
}

/// The level of a lint entry: `"deny"` or `{ level = "deny", priority = 1 }`.
fn level(v: &Value) -> Option<&str> {
    v.as_str().or_else(|| v.as_table()?.get("level")?.as_str())
}

/// What is missing or weaker than the template in `[workspace.lints.<tool>]`.
pub(crate) fn weaker(root: &Table, tool: &str, required: &[&str]) -> Vec<String> {
    let lints = at(root, &["workspace", "lints", tool]).and_then(Value::as_table);
    let empty = Table::new();
    let lints = lints.unwrap_or(&empty);
    let mut wrong: Vec<String> = required
        .iter()
        .filter(|l| !matches!(lints.get(**l).and_then(level), Some("deny" | "forbid")))
        .map(|l| format!("{tool}::{l} is not denied"))
        .collect();
    wrong.extend(
        lints
            .iter()
            .filter(|(_, v)| level(v) == Some("allow"))
            .map(|(k, _)| format!("{tool}::{k} is set to allow")),
    );
    wrong
}

/// Whether `unsafe_code` is forbidden, not merely denied.
pub(crate) fn unsafe_forbidden(root: &Table) -> bool {
    at(root, &["workspace", "lints", "rust", "unsafe_code"]).and_then(level) == Some("forbid")
}

/// Whether a member's manifest takes the workspace lints.
pub(crate) fn takes_workspace_lints(manifest: &Table) -> bool {
    at(manifest, &["lints", "workspace"]).and_then(Value::as_bool) == Some(true)
}

fn int(t: &Table, key: &str) -> Option<i64> {
    t.get(key).and_then(Value::as_integer)
}

fn paths(t: &Table, key: &str) -> Vec<String> {
    let entries = t
        .get(key)
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    entries
        .iter()
        .filter_map(|e| e.as_str().or_else(|| e.as_table()?.get("path")?.as_str()))
        .map(str::to_owned)
        .collect()
}

/// What `clippy.toml` loosens against the standard.
pub(crate) fn clippy_config(t: &Table) -> Vec<String> {
    let mut wrong = Vec::new();
    if int(t, "cognitive-complexity-threshold").is_none_or(|n| n > 8) {
        wrong.push("cognitive-complexity-threshold must be at most 8".to_owned());
    }
    if int(t, "too-many-lines-threshold").is_none_or(|n| n > 100) {
        wrong.push("too-many-lines-threshold must be at most 100".to_owned());
    }
    let methods = paths(t, "disallowed-methods");
    let types = paths(t, "disallowed-types");
    let missing = BANNED_METHODS
        .iter()
        .filter(|m| !methods.iter().any(|p| p == *m))
        .chain(
            BANNED_TYPES
                .iter()
                .filter(|m| !types.iter().any(|p| p == *m)),
        );
    wrong.extend(missing.map(|m| format!("{m} is no longer disallowed")));
    wrong
}

/// Whether a line of code sets a lint aside for a whole crate or module, or hides an allow.
pub(crate) fn sets_lints_aside(line: &str) -> bool {
    let inner = line.starts_with("#![") && (line.contains("allow(") || line.contains("expect("));
    let hidden = line.starts_with("#[cfg_attr") && line.contains("allow(");
    inner || hidden
}

/// Files that would loosen the lints behind the workspace's back: a `clippy.toml` other than the
/// root's, which clippy prefers for the crates below it, or a cargo config setting `rustflags`.
pub(crate) fn loosening_files(root: &Path) -> Vec<String> {
    let others = walk(root, &|p: &Path| {
        p.file_name()
            .is_some_and(|n| n == "clippy.toml" || n == ".clippy.toml")
    })
    .into_iter()
    .filter(|p| *p != root.join("clippy.toml"))
    .map(|p| format!("{}: only the root clippy.toml", name(&p)));
    let configs = [".cargo/config.toml", ".cargo/config"]
        .iter()
        .map(|c| root.join(c))
        .filter(|p| {
            let t = read(p).to_lowercase();
            t.contains("rustflags") || t.contains("cap-lints")
        })
        .map(|p| format!("{}: sets rustflags", name(&p)));
    others.chain(configs).collect()
}
