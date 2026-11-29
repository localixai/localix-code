//! The chat's page in the window. Its one script runs by its SHA-384, so a page that was altered
//! never runs one; the tab tells it everything as data (`A`): what localixd said, as it said it.
//! The agent's Markdown is drawn by flowdown (`flowdown.js`, `flowdown.css`, built by
//! `scripts/flowdown.sh`), which runs as part of that one script.

use std::path::Path;

use serde_json::{Value, json};

/// The page's script, and its SHA-384: the page's policy runs it by that hash.
pub(super) const SCRIPT: &str = concat!(
    include_str!("../page/kit.js"),
    include_str!("../page/across.js"),
    include_str!("flowdown.js"),
    "\n",
    include_str!("page.js")
);
pub(super) const SCRIPT_SHA384: &str =
    "5Njo00sbxgGMBivEvbRXpEVPbXdrSw2K3EYbR0CJ0lxvZM3iuFTkGcSJwMaYUr7D";

/// The page, titled `title`.
pub(super) fn page(title: &str) -> String {
    let title = crate::page::escaped(title);
    // The script first: the words put in after it are never read as a place for it.
    include_str!("page.html")
        .replacen("{{flowdown}}", include_str!("flowdown.css"), 1)
        .replacen("{{script}}", SCRIPT, 1)
        .replacen("{{hash}}", SCRIPT_SHA384, 1)
        .replacen("{{title}}", &title, 1)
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
