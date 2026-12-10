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
use super::wire::types::{
    Merged5, Merged5Object5, Merged5Object5Kind, TerminalTextFromType, TerminalsClearParams,
    TerminalsOfProcessParams, TerminalsOpenParamsTypeEnvItem, TerminalsTextParams,
    TerminalsWaitParams,
};
use crate::surface::{CellPixels, FindStep};

/// What a terminal is opened with: in `cwd`, `columns` by `lines`, running `command` as the
/// person's plain shell runs a line (none: the person's shell itself), `restore` shown faint
/// before the program's first output (none: nothing).
pub(in crate::terminal) struct Opened<'a> {
    pub(in crate::terminal) cwd: &'a std::path::Path,
    pub(in crate::terminal) size: (u16, u16),
    pub(in crate::terminal) command: Option<&'a str>,
    pub(in crate::terminal) restore: Option<&'a str>,
    /// The whole environment its shell runs with, in place of the daemon's (an agent's own, for
    /// a terminal it opens); none: the daemon's.
    pub(in crate::terminal) env: Option<&'a [(String, String)]>,
}

pub(in crate::terminal) fn open(opened: &Opened<'_>) -> TerminalsOpenParams {
    let (columns, lines) = opened.size;
    let shell = MergedObject3 {
        kind: MergedObject3Kind::Shell,
        command: opened.command.map(str::to_owned),
        extra: BTreeMap::new(),
    };
    TerminalsOpenParams {
        source: Merged::Object3(shell),
        cwd: Some(opened.cwd.to_string_lossy().into_owned()),
        cols: Integer::from(u32::from(columns.max(1))),
        rows: Integer::from(u32::from(lines.max(1))),
        restore: opened.restore.map(str::to_owned),
        env: opened.env.map(|env| {
            (env.iter())
                .map(|(name, value)| TerminalsOpenParamsTypeEnvItem {
                    name: name.clone(),
                    value: value.clone(),
                    extra: BTreeMap::new(),
                })
                .collect()
        }),
        meta: None,
        extra: BTreeMap::new(),
    }
}

pub(in crate::terminal) fn attach(id: &str) -> TerminalsAttachParams {
    TerminalsAttachParams {
        terminal_id: id.to_owned(),
        meta: None,
        extra: BTreeMap::new(),
    }
}

pub(in crate::terminal) fn close(id: &str) -> TerminalsCloseParams {
    TerminalsCloseParams {
        terminal_id: id.to_owned(),
        meta: None,
        extra: BTreeMap::new(),
    }
}

pub(in crate::terminal) fn input(id: &str, events: Vec<TerminalInput>) -> TerminalsInputParams {
    TerminalsInputParams {
        terminal_id: id.to_owned(),
        events,
        meta: None,
        extra: BTreeMap::new(),
    }
}

/// The new size in cells, and a cell's in pixels where a view draws it (none: zero).
pub(in crate::terminal) fn resize(
    id: &str,
    (columns, lines): (u16, u16),
    cell: CellPixels,
) -> TerminalsResizeParams {
    let pixels = |n: u32| (n > 0).then(|| Integer::from(n));
    TerminalsResizeParams {
        terminal_id: id.to_owned(),
        cols: Integer::from(u32::from(columns.max(1))),
        rows: Integer::from(u32::from(lines.max(1))),
        cell_width: pixels(cell.width),
        cell_height: pixels(cell.height),
        meta: None,
        extra: BTreeMap::new(),
    }
}

pub(in crate::terminal) fn scroll(id: &str, by: i64) -> TerminalsScrollParams {
    TerminalsScrollParams {
        terminal_id: id.to_owned(),
        by: Integer::from(by),
        meta: None,
        extra: BTreeMap::new(),
    }
}

/// The viewer's rows from the history's `row` (0 the oldest kept); none: the screen again.
pub(in crate::terminal) fn scroll_to(id: &str, row: Option<u64>) -> TerminalsScrollToParams {
    TerminalsScrollToParams {
        terminal_id: id.to_owned(),
        row: row.map(Integer::from),
        meta: None,
        extra: BTreeMap::new(),
    }
}

pub(in crate::terminal) fn select(id: &str, select: Select) -> TerminalsSelectParams {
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

pub(in crate::terminal) fn copy(id: &str) -> TerminalsCopyParams {
    TerminalsCopyParams {
        terminal_id: id.to_owned(),
        meta: None,
        extra: BTreeMap::new(),
    }
}

/// A step of the viewer's find; none for a step the contract has no word for (a recount, which
/// the daemon does as output comes).
pub(in crate::terminal) fn find(id: &str, step: &FindStep) -> Option<TerminalsFindParams> {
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

pub(in crate::terminal) fn link_at(id: &str, (x, y): (u16, u16)) -> TerminalsLinkAtParams {
    TerminalsLinkAtParams {
        terminal_id: id.to_owned(),
        x: Integer::from(u32::from(x)),
        y: Integer::from(u32::from(y)),
        meta: None,
        extra: BTreeMap::new(),
    }
}

/// The last `lines` rows of the terminal's history and screen together, as text.
pub(in crate::terminal) fn history(id: &str, lines: usize) -> TerminalsTextParams {
    TerminalsTextParams {
        terminal_id: id.to_owned(),
        from: Some(TerminalTextFromType::History),
        lines: Some(Integer::from(
            u64::try_from(lines.clamp(1, 10_000)).unwrap_or(1),
        )),
        meta: None,
        extra: BTreeMap::new(),
    }
}

/// The terminal's screen, as text.
pub(in crate::terminal) fn screen(id: &str) -> TerminalsTextParams {
    TerminalsTextParams {
        terminal_id: id.to_owned(),
        from: Some(TerminalTextFromType::Screen),
        lines: None,
        meta: None,
        extra: BTreeMap::new(),
    }
}

/// The terminal's history let go of, its screen kept.
pub(in crate::terminal) fn clear(id: &str) -> TerminalsClearParams {
    TerminalsClearParams {
        terminal_id: id.to_owned(),
        meta: None,
        extra: BTreeMap::new(),
    }
}

/// The terminal whose process tree holds `pid`.
pub(in crate::terminal) fn of_process(pid: u32) -> TerminalsOfProcessParams {
    TerminalsOfProcessParams {
        pid: Integer::from(pid),
        meta: None,
        extra: BTreeMap::new(),
    }
}

/// What an agent waits for after it typed (`settled`): `text` showing (more times than when the
/// terminal was last typed into, with `after_input`), else the output settling; at most `most`.
pub(in crate::terminal) fn settled(
    id: &str,
    text: Option<&str>,
    after_input: bool,
    most: std::time::Duration,
) -> TerminalsWaitParams {
    let millis = u64::try_from(most.as_millis()).unwrap_or(u64::MAX);
    TerminalsWaitParams {
        terminal_id: id.to_owned(),
        r#for: Merged5::Object5(Merged5Object5 {
            kind: Merged5Object5Kind::Settled,
            text: text.map(str::to_owned),
            after_input: after_input.then_some(true),
            extra: BTreeMap::new(),
        }),
        timeout_ms: Integer::from(millis.clamp(1, 600_000)),
        meta: None,
        extra: BTreeMap::new(),
    }
}
