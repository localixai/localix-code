//! The chat's page in the window. Its one script runs by its SHA-384, so a page that was altered
//! never runs one; the tab tells it everything as data (`A`): what localixd said, as it said it.
//! The chat and its Markdown are built by `scripts/ui/build.js`; Rust owns only the shell.

use std::path::Path;

use serde_json::{Value, json};

/// The page's script, and its SHA-384: the page's policy runs it by that hash.
pub(super) const SCRIPT: &str = concat!(
    include_str!("../page/kit.js"),
    include_str!("../page/across.js"),
    include_str!("chat.bundle.js")
);
pub(super) const SCRIPT_SHA384: &str = include_str!("chat.sha384");

/// The page, titled `title`.
pub(super) fn page(title: &str) -> String {
    crate::page::bundled(
        "chat",
        title,
        include_str!("flowdown.css"),
        SCRIPT,
        SCRIPT_SHA384,
    )
}

/// The frame that tells the page `what` (`begun`, `recv`, `closed`, `failed`), with `data`: JSON
/// already, checked where it was read.
pub(super) fn frame(what: &str, data: &str) -> String {
    format!("A({},{data})", Value::from(what))
}

/// What the page is told as its link begins: the project's folder, where its sessions are.
pub(super) fn begun(folder: &Path) -> String {
    json!({ "folder": folder.display().to_string(), "version": env!("CARGO_PKG_VERSION") })
        .to_string()
}

#[cfg(test)]
#[path = "page_tests.rs"]
mod tests;
