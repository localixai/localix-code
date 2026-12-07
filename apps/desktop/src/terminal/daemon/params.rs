//! The params of each request the client makes of the daemon's terminals, built from the types
//! generated from its schema (`wire.rs`), so a field the contract renames or adds fails the build
//! here rather than the daemon's check at run time.

use std::collections::BTreeMap;

use super::wire::types::{
    Integer, Merged, MergedObject3, MergedObject3Kind, TerminalInput, TerminalsAttachParams,
    TerminalsCloseParams, TerminalsInputParams, TerminalsOpenParams, TerminalsResizeParams,
    TerminalsScrollParams,
};

/// The person's shell in `cwd`, `columns` by `lines`.
pub(super) fn open_shell(
    cwd: &std::path::Path,
    (columns, lines): (u16, u16),
) -> TerminalsOpenParams {
    let shell = MergedObject3 {
        kind: MergedObject3Kind::Shell,
        extra: BTreeMap::new(),
    };
    TerminalsOpenParams {
        source: Merged::Object3(shell),
        cwd: Some(cwd.to_string_lossy().into_owned()),
        cols: Integer::from(u32::from(columns.max(1))),
        rows: Integer::from(u32::from(lines.max(1))),
        meta: None,
        extra: BTreeMap::new(),
    }
}

pub(super) fn attach(id: &str) -> TerminalsAttachParams {
    TerminalsAttachParams {
        terminal_id: id.to_owned(),
        meta: None,
        extra: BTreeMap::new(),
    }
}

pub(super) fn close(id: &str) -> TerminalsCloseParams {
    TerminalsCloseParams {
        terminal_id: id.to_owned(),
        meta: None,
        extra: BTreeMap::new(),
    }
}

pub(super) fn input(id: &str, events: Vec<TerminalInput>) -> TerminalsInputParams {
    TerminalsInputParams {
        terminal_id: id.to_owned(),
        events,
        meta: None,
        extra: BTreeMap::new(),
    }
}

pub(super) fn resize(id: &str, (columns, lines): (u16, u16)) -> TerminalsResizeParams {
    TerminalsResizeParams {
        terminal_id: id.to_owned(),
        cols: Integer::from(u32::from(columns.max(1))),
        rows: Integer::from(u32::from(lines.max(1))),
        meta: None,
        extra: BTreeMap::new(),
    }
}

pub(super) fn scroll(id: &str, by: i64) -> TerminalsScrollParams {
    TerminalsScrollParams {
        terminal_id: id.to_owned(),
        by: Integer::from(by),
        meta: None,
        extra: BTreeMap::new(),
    }
}
