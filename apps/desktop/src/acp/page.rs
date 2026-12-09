//! The chat's page in the window. Its one script runs by its SHA-384, so a page that was altered
//! never runs one; the tab tells it everything as data (`A`): what localixd said, as it said it.
//! The chat and its Markdown are built by `ui/build.ts`; Rust owns only the shell.

use std::path::Path;

use serde_json::{Value, json};

/// The page's script, and its SHA-384: the page's policy runs it by that hash.
pub(super) const SCRIPT: &str = concat!(
    include_str!("../page/kit.js"),
    include_str!("../page/across.js"),
    include_str!("../page/find.js"),
    include_str!("chat.bundle.js")
);
pub(super) const SCRIPT_SHA384: &str = include_str!("chat.sha384");

/// The page, titled `title`, with the window's find row above the chat (`page::FIND_ROW`).
pub(super) fn page(title: &str) -> String {
    crate::page::bundled_finding(
        "chat",
        title,
        concat!(
            include_str!("ui.css"),
            include_str!("../page/diff-lines.css")
        ),
        SCRIPT,
        SCRIPT_SHA384,
    )
}

/// The page as the app's welcome (`Kind::welcome`): the chat's own page, its root marked
/// `data-welcome`, so it draws the welcome alone and says `welcome done` at its end
/// (`ui/chat/entry.tsx`).
pub(super) fn welcome() -> String {
    page("Welcome to Localix Code").replacen("<html", "<html data-welcome", 1)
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

/// What the page is told as its link begins: the project's folder, where its sessions are,
/// whether it begins in place of one that ended on purpose (the page opens the chat it had), and
/// the chat its tab kept (`kept`: the one it showed before a restart or a reload), to open on, and
/// where its agents reach the window's tools with the token they take (`mcp`), when they do.
pub(super) fn begun(
    folder: &Path,
    again: bool,
    kept: Option<&str>,
    access: Option<&crate::kind::Access>,
) -> String {
    let folder = folder.display().to_string();
    let version = env!("CARGO_PKG_VERSION");
    let mcp = access.map(|access| json!({ "url": access.url, "token": access.token }));
    json!({ "folder": folder, "version": version, "again": again, "kept": kept, "mcp": mcp })
        .to_string()
}

#[cfg(test)]
#[path = "page_tests.rs"]
mod tests;
