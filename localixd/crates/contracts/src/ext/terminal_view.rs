//! What one viewer of a terminal does with what it is shown (`_ai.localix/terminals/select`,
//! `copy`, `find`, `linkAt`, `scrollTo`): every connection attached keeps its own first row in
//! view, its own selection and its own find, so a phone reading back through the history moves
//! nothing on a laptop's screen. A cell is said as a frame says it: column `x` and row `y` of the
//! rows that connection is shown. Closed unions (P3): an action or a step of a kind this build
//! does not know is refused with `-32602`, the reason naming the field.

use serde::{Deserialize, Serialize};

use crate::ext::terminal_frame::{CellAt, TerminalMark};
use crate::ids::TerminalId;
use crate::wire::{Count, Meta, chars_within, present, text};

text!(
    /// What a find looks for: 1 to 1024 characters.
    FindText,
    "a text of 1 to 1024 characters",
    |text| chars_within(text, 1, 1024).then_some(text)
);

/// What a viewer does to its selection.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "action",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum TerminalSelect {
    /// Starts a selection at a cell (a press of the pointer): the cell alone.
    Start {
        /// The column.
        x: CellAt,
        /// The row of those shown.
        y: CellAt,
    },
    /// Moves the end of the selection to a cell (the pointer dragged), its start kept and its
    /// kind (a block stays one); a selection from that cell alone when there is none.
    Extend {
        /// The column.
        x: CellAt,
        /// The row of those shown.
        y: CellAt,
    },
    /// Starts a block selection at a cell (a press with Option and Command held): the cell
    /// alone, and an `extend` after it takes the columns between its corners in every row.
    Block {
        /// The column.
        x: CellAt,
        /// The row of those shown.
        y: CellAt,
    },
    /// Selects the word a cell is part of (a double click).
    Word {
        /// The column.
        x: CellAt,
        /// The row of those shown.
        y: CellAt,
    },
    /// Selects the line a cell is part of, the rows it wrapped over included (a triple click).
    Line {
        /// The column.
        x: CellAt,
        /// The row of those shown.
        y: CellAt,
    },
    /// Selects the whole history and screen.
    All,
    /// Ends the selection.
    Clear,
}

/// `_ai.localix/terminals/select`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsSelectParams {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// What to do.
    pub select: TerminalSelect,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/terminals/copy`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsCopyResult {
    /// The selected text as it is copied (a wrapped line joined, trailing blanks left out);
    /// absent when nothing is selected.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub text: Option<String>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// A step of a viewer's find.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum TerminalFind {
    /// Looks for a text in the history and the screen: the newest match is current.
    Query {
        /// What to look for.
        text: FindText,
        /// Whether case counts; absent, it does not (Straße finds STRASSE).
        #[serde(
            default,
            deserialize_with = "present",
            skip_serializing_if = "Option::is_none"
        )]
        case: Option<bool>,
    },
    /// The next match up, toward older output, around the top to the newest.
    Next,
    /// The next match down, around the bottom to the oldest.
    Previous,
    /// Ends the find.
    Close,
}

/// `_ai.localix/terminals/find`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsFindParams {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// The step.
    pub find: TerminalFind,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/terminals/find`'s result: where the find is.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsFindResult {
    /// The current match, counted from the top from 1; 0 for none.
    pub at: Count,
    /// How many matches there are.
    pub total: Count,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/terminals/linkAt`'s params: a cell of the rows this connection is shown.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsLinkAtParams {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// The column.
    pub x: CellAt,
    /// The row of those shown.
    pub y: CellAt,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/terminals/linkAt`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsLinkAtResult {
    /// What the cell links to: the address a program gave its text (OSC 8), or an address or a
    /// path written in its line; absent when it links to nothing.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub uri: Option<String>,
    /// The stretches of the rows shown that the link covers, so a client underlines it whole;
    /// with `uri`.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub stretches: Option<Vec<TerminalMark>>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/terminals/scrollTo`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsScrollToParams {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// The row of the history to show first, as a frame's `scroll.offset` counts it (0 is the
    /// oldest kept); absent, the view goes back to the screen and follows the output.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub row: Option<Count>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

crate::wire::objects!(
    TerminalsSelectParams,
    TerminalsCopyResult,
    TerminalsFindParams,
    TerminalsFindResult,
    TerminalsLinkAtParams,
    TerminalsLinkAtResult,
    TerminalsScrollToParams,
);
