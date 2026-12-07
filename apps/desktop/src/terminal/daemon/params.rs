//! The params of each request the client makes of the daemon's terminals, built from the types
//! generated from its schema (`wire.rs`), so a field the contract renames or adds fails the build
//! here rather than the daemon's check at run time.

use std::collections::BTreeMap;

use super::pointer::Select;
use super::wire::types::{
    Integer, Merged, Merged3, Merged3Object, Merged3Object3, Merged3Object3Action, Merged3Object4,
    Merged3Object4Action, Merged3Object5, Merged3Object5Action, Merged3Object6,
    Merged3Object6Action, Merged3Object7, Merged3Object7Action, Merged3ObjectAction, Merged4,
    Merged4Object, Merged4Object2, Merged4Object2Type, Merged4Object3, Merged4Object3Type,
    Merged4Object4, Merged4Object4Type, Merged4ObjectType, MergedObject3, MergedObject3Kind,
    TerminalInput, TerminalsAttachParams, TerminalsCloseParams, TerminalsCopyParams,
    TerminalsFindParams, TerminalsInputParams, TerminalsLinkAtParams, TerminalsOpenParams,
    TerminalsResizeParams, TerminalsScrollParams, TerminalsScrollToParams, TerminalsSelectParams,
};
use crate::surface::FindStep;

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

/// The viewer's rows from the history's `row` (0 the oldest kept); none: the screen again.
pub(super) fn scroll_to(id: &str, row: Option<u64>) -> TerminalsScrollToParams {
    TerminalsScrollToParams {
        terminal_id: id.to_owned(),
        row: row.map(Integer::from),
        meta: None,
        extra: BTreeMap::new(),
    }
}

pub(super) fn select(id: &str, select: Select) -> TerminalsSelectParams {
    let cell = |x: u16, y: u16| (Integer::from(u32::from(x)), Integer::from(u32::from(y)));
    let extra = BTreeMap::new;
    let select = match select {
        Select::Start(x, y) => {
            let (x, y) = cell(x, y);
            let action = Merged3ObjectAction::Start;
            Merged3::Object(Merged3Object {
                action,
                x,
                y,
                extra: extra(),
            })
        }
        Select::Extend(x, y) => {
            let (x, y) = cell(x, y);
            let action = Merged3Object3Action::Extend;
            Merged3::Object3(Merged3Object3 {
                action,
                x,
                y,
                extra: extra(),
            })
        }
        Select::Word(x, y) => {
            let (x, y) = cell(x, y);
            let action = Merged3Object4Action::Word;
            Merged3::Object4(Merged3Object4 {
                action,
                x,
                y,
                extra: extra(),
            })
        }
        Select::Line(x, y) => {
            let (x, y) = cell(x, y);
            let action = Merged3Object5Action::Line;
            Merged3::Object5(Merged3Object5 {
                action,
                x,
                y,
                extra: extra(),
            })
        }
        Select::All => Merged3::Object6(Merged3Object6 {
            action: Merged3Object6Action::All,
            extra: extra(),
        }),
        Select::Clear => Merged3::Object7(Merged3Object7 {
            action: Merged3Object7Action::Clear,
            extra: extra(),
        }),
    };
    TerminalsSelectParams {
        terminal_id: id.to_owned(),
        select,
        meta: None,
        extra: BTreeMap::new(),
    }
}

pub(super) fn copy(id: &str) -> TerminalsCopyParams {
    TerminalsCopyParams {
        terminal_id: id.to_owned(),
        meta: None,
        extra: BTreeMap::new(),
    }
}

/// A step of the viewer's find; none for a step the contract has no word for (a recount, which
/// the daemon does as output comes).
pub(super) fn find(id: &str, step: &FindStep) -> Option<TerminalsFindParams> {
    let extra = BTreeMap::new;
    let find = match step {
        // Nothing to look for ends the find, as the app's own terminal does.
        FindStep::Needle(text) if text.is_empty() => Merged4::Object4(Merged4Object4 {
            r#type: Merged4Object4Type::Close,
            extra: extra(),
        }),
        FindStep::Needle(text) => Merged4::Object(Merged4Object {
            r#type: Merged4ObjectType::Query,
            text: text.chars().take(1024).collect(),
            case: None,
            extra: extra(),
        }),
        FindStep::Next => Merged4::Object2(Merged4Object2 {
            r#type: Merged4Object2Type::Next,
            extra: extra(),
        }),
        FindStep::Previous => Merged4::Object3(Merged4Object3 {
            r#type: Merged4Object3Type::Previous,
            extra: extra(),
        }),
        FindStep::Close => Merged4::Object4(Merged4Object4 {
            r#type: Merged4Object4Type::Close,
            extra: extra(),
        }),
        FindStep::Again => return None,
    };
    Some(TerminalsFindParams {
        terminal_id: id.to_owned(),
        find,
        meta: None,
        extra: BTreeMap::new(),
    })
}

pub(super) fn link_at(id: &str, (x, y): (u16, u16)) -> TerminalsLinkAtParams {
    TerminalsLinkAtParams {
        terminal_id: id.to_owned(),
        x: Integer::from(u32::from(x)),
        y: Integer::from(u32::from(y)),
        meta: None,
        extra: BTreeMap::new(),
    }
}
