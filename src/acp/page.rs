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

/// The frame that tells the page `what` (`installing`, `begun`, `closed`, `failed`) of link
/// `link`, with `data`: JSON already, checked where it was read. Links are numbered in the order
/// they began, so the page drops what a link it no longer has said late.
pub(super) fn frame(what: &str, data: &str, link: u64) -> String {
    format!("A({},{data},{link})", Value::from(what))
}

/// The frame that tells the page `what` the window knows apart from any link (`editor`,
/// `sources`, `icons`, `dropped`, `exists`, `context`), with `data`: JSON already. It names no link, so
/// the page takes it whichever link it has.
pub(super) fn told(what: &str, data: &str) -> String {
    format!("A({},{data})", Value::from(what))
}

/// The frame that hands the page the messages of link `link` that one read brought, in order:
/// each JSON already, checked where it was read, and passed as it was written.
pub(super) fn batch(messages: &[String], link: u64) -> String {
    let length: usize = messages.iter().map(|message| message.len() + 1).sum();
    let mut frame = String::with_capacity(length + 32);
    frame.push_str("A(\"batch\",[");
    for (at, message) in messages.iter().enumerate() {
        if at > 0 {
            frame.push(',');
        }
        frame.push_str(message);
    }
    frame.push_str("],");
    frame.push_str(&link.to_string());
    frame.push(')');
    frame
}

/// What the page is told as its link begins: the project's folder, where its sessions are, and
/// whether it begins in place of one that ended on purpose (the page opens the chat it had).
pub(super) fn begun(folder: &Path, again: bool) -> String {
    let folder = folder.display().to_string();
    json!({ "folder": folder, "version": env!("CARGO_PKG_VERSION"), "again": again }).to_string()
}

#[cfg(test)]
#[path = "page_tests.rs"]
mod tests;
