//! What a client reads of a terminal without viewing it (`_ai.localix/terminals/text`,
//! `snapshot`, `wait`): its text, its whole screen as a frame, and a wait for something to show
//! or happen in it, each bounded (S6). An agent's tool reads a terminal so: it types, waits for
//! the command's end or a text, then reads what came. Closed unions (P3): a kind this build does
//! not know is refused with `-32602`, the reason naming the field.

use serde::{Deserialize, Serialize};

use crate::ext::terminal_frame::TerminalFrame;
use crate::ext::terminal_view::FindText;
use crate::ids::TerminalId;
use crate::wire::{Count, Meta, Open, SafeInt, True, Variant, Whole, present};

/// The most bytes of text `text` answers: what comes before is cut.
pub const TEXT_MOST: usize = 1 << 20;

/// How many rows `text` reads of the history and the screen: 1 to 10,000.
pub type TextLines = Whole<1, 10_000>;

/// How long a `wait` waits, in milliseconds: 1 to 600,000 (ten minutes).
pub type WaitMs = Whole<1, 600_000>;

/// Which of a terminal's text `text` reads.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TerminalTextFrom {
    /// The rows on the screen.
    Screen,
    /// The last rows of the history and the screen together.
    History,
}

/// `_ai.localix/terminals/text`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsTextParams {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// What to read; absent, the screen.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub from: Option<TerminalTextFrom>,
    /// How many of the last rows `history` reads; absent, 1000.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub lines: Option<TextLines>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/terminals/text`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsTextResult {
    /// The text, a line per row, blanks at the ends of rows and blank rows at the end left out.
    pub text: String,
    /// `true` when what came before the last [`TEXT_MOST`] bytes was cut.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub cut: Option<True>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/terminals/snapshot`'s result: the whole screen, as a full frame shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsSnapshotResult {
    /// The screen at the bottom of the history, nothing selected, as `attach` sends it first.
    pub frame: TerminalFrame,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// What a `wait` waits for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum TerminalWaitFor {
    /// A text on the screen (case counts, a row that wraps joined to the next), looked for after
    /// each read of the program's output; met at once when it is there already.
    Text {
        /// What to wait for.
        text: FindText,
    },
    /// The shell's next prompt.
    Prompt,
    /// The end of the shell's next command, with its exit status.
    CommandEnded,
    /// The program's end, with its exit code; met at once when it has ended.
    Exited,
    /// What an agent waits for after it typed: a text that shows anew, the shell's command
    /// ended, the output settled, the program asking for a hidden line or ended; answered with
    /// how it ended ([`TerminalWaitUntil`]).
    Settled {
        /// A text to wait for (case counts); absent, the output settling.
        #[serde(
            default,
            deserialize_with = "present",
            skip_serializing_if = "Option::is_none"
        )]
        text: Option<FindText>,
        /// `true`: the text must show more times than it did when a client last typed into the
        /// terminal, that input's own echo counted; absent or `false`, more times than when the
        /// wait began.
        #[serde(
            default,
            deserialize_with = "present",
            skip_serializing_if = "Option::is_none"
        )]
        after_input: Option<bool>,
    },
}

/// How a `settled` wait ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TerminalWaitUntil {
    /// The text showed.
    Matched,
    /// The program ended, with its exit code.
    Exited,
    /// The shell said the command typed into it ended and ran nothing since, with its exit
    /// status and how long it took.
    Finished,
    /// The output stood still.
    Settled,
    /// The program reads a line it does not show (a password): it goes on only once that is
    /// typed.
    Asking,
    /// The time ran out with the shell's command still at work.
    Running,
    /// The time ran out.
    Deadline,
}

impl Variant for TerminalWaitUntil {}

/// `_ai.localix/terminals/wait`'s params.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsWaitParams {
    /// The terminal.
    #[serde(rename = "terminalId")]
    pub terminal_id: TerminalId,
    /// What to wait for.
    #[serde(rename = "for")]
    pub until: TerminalWaitFor,
    /// How long to wait at most.
    #[serde(rename = "timeoutMs")]
    pub timeout_ms: WaitMs,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/terminals/wait`'s result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct TerminalsWaitResult {
    /// Whether it came: `false` when the time ran out, or the program ended or the terminal was
    /// closed before it could. For `settled`: with a text, whether it showed; without, `false`
    /// only when the time ran out (`running`, `deadline`).
    pub met: bool,
    /// The command's exit status (`commandEnded`, when the shell said one) or the program's exit
    /// code (`exited`, when it ended by one).
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub exit: Option<SafeInt>,
    /// How a `settled` wait ended; absent for the other kinds.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub until: Option<Open<TerminalWaitUntil>>,
    /// How long the command took, in milliseconds, when a `settled` wait ended `finished`.
    #[serde(
        rename = "tookMs",
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub took_ms: Option<Count>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

crate::wire::objects!(
    TerminalsTextParams,
    TerminalsTextResult,
    TerminalsSnapshotResult,
    TerminalsWaitParams,
    TerminalsWaitResult,
);
