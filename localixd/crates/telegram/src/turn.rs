//! A running turn as the person sees it in its topic: one status message (what the agent is
//! doing, its plan, its last tool calls), sent at the turn's start and edited at most once per
//! edit gap; and the answer, gathered until the turn ends and then sent as messages of its own.
//! Everything kept is bounded (S6): the plan's steps and the tools shown, and the answer's
//! bytes, past which the answer says it was cut.

use std::collections::VecDeque;
use std::time::Duration;

use localixd_contracts::time::Now;

use crate::ids::{CallId, MessageId, ToolId};
use crate::io::{AgentEvent, PlanItem, PlanState, TurnEnd};
use crate::markdown::escape_into;
use crate::split::{MESSAGE_LIMIT, Text, pieces};

/// The most bytes of an answer kept; the rest is in the session.
pub const ANSWER_MOST: usize = 256 * 1024;

/// The most plan steps a status shows.
const PLAN_LINES: usize = 10;

/// The most tool calls a turn remembers, to mark them ended.
const TOOLS_KEPT: usize = 64;

/// The most characters of one line of a status.
const LINE_MOST: usize = 120;

/// The most tool calls a status shows, whatever the settings say: with [`PLAN_LINES`] and
/// [`LINE_MOST`], a status stays within one message even when every character counts twice.
pub const TOOL_LINES_MOST: usize = 5;

/// Where a turn's status message is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Status {
    /// Not on screen: its send failed.
    Gone,
    /// Sent; Telegram has not said its id yet.
    Sending(CallId),
    /// On screen, last drawn at `drawn_at`.
    Shown { message: MessageId, drawn_at: Now },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Tool {
    Running,
    Done,
    Failed,
}

/// One running turn.
#[derive(Debug)]
pub(crate) struct Turn {
    pub(crate) status: Status,
    /// The status shows less than the turn has: draw it again at the next chance.
    pub(crate) dirty: bool,
    plan: Vec<PlanItem>,
    tools: VecDeque<(ToolId, String, Tool)>,
    writing: bool,
    answer: String,
    cut: bool,
}

impl Turn {
    /// A turn whose status is being sent by `call`.
    pub(crate) fn new(call: CallId) -> Self {
        Self {
            status: Status::Sending(call),
            dirty: false,
            plan: Vec::new(),
            tools: VecDeque::new(),
            writing: false,
            answer: String::new(),
            cut: false,
        }
    }

    /// The agent's event drawn into the turn; a turn's end and a permission are the channel's.
    pub(crate) fn apply(&mut self, event: AgentEvent) {
        match event {
            AgentEvent::Text(text) => {
                self.dirty |= !self.writing;
                self.writing = true;
                self.gather(&text);
            }
            AgentEvent::ToolStarted { tool, title } => {
                self.tools.push_back((tool, title, Tool::Running));
                if self.tools.len() > TOOLS_KEPT {
                    self.tools.pop_front();
                }
                self.dirty = true;
            }
            AgentEvent::ToolEnded { tool, failed } => {
                if let Some(found) = self.tools.iter_mut().find(|(id, ..)| *id == tool) {
                    found.2 = if failed { Tool::Failed } else { Tool::Done };
                    self.dirty = true;
                }
            }
            AgentEvent::Plan(plan) => {
                self.plan = plan;
                self.dirty = true;
            }
            AgentEvent::Permission(_) | AgentEvent::TurnEnded(_) => {}
        }
    }

    fn gather(&mut self, text: &str) {
        let room = ANSWER_MOST.saturating_sub(self.answer.len());
        let mut end = text.len().min(room);
        while !text.is_char_boundary(end) {
            end -= 1;
        }
        let (kept, rest) = text.split_at_checked(end).unwrap_or(("", text));
        self.answer.push_str(kept);
        self.cut |= !rest.is_empty();
    }

    /// When the status should be drawn again: `gap` after its last draw, while it shows less
    /// than the turn has.
    pub(crate) fn edit_at(&self, gap: Duration) -> Option<Now> {
        match self.status {
            Status::Shown { drawn_at, .. } if self.dirty => Some(drawn_at.after(gap)),
            Status::Shown { .. } | Status::Gone | Status::Sending(_) => None,
        }
    }

    /// The status as it stands, the last `tool_lines` tool calls shown.
    pub(crate) fn draw(&self, tool_lines: usize) -> Text {
        let mut text = Text {
            html: String::new(),
            plain: String::new(),
        };
        let head = if self.writing {
            "Writing the answer…"
        } else {
            "Working…"
        };
        text.html.push_str("<i>");
        escape_into(head, &mut text.html);
        text.html.push_str("</i>");
        text.plain.push_str(head);
        for step in self.plan.iter().take(PLAN_LINES) {
            let mark = match step.state {
                PlanState::Pending => "○",
                PlanState::Active => "▸",
                PlanState::Done => "✓",
            };
            line(&mut text, mark, &step.text);
        }
        let skip = self
            .tools
            .len()
            .saturating_sub(tool_lines.min(TOOL_LINES_MOST));
        for (_, title, state) in self.tools.iter().skip(skip) {
            let mark = match state {
                Tool::Running => "▸",
                Tool::Done => "✓",
                Tool::Failed => "✗",
            };
            line(&mut text, mark, title);
        }
        text
    }

    /// The answer as messages, with how the turn ended said after it.
    pub(crate) fn answer(&self, end: &TurnEnd) -> Vec<Text> {
        let mut answer = self.answer.trim().to_owned();
        let after = match end {
            TurnEnd::Ended if answer.is_empty() => Some("Done.".to_owned()),
            TurnEnd::Ended => None,
            TurnEnd::Cancelled => Some("_Stopped._".to_owned()),
            TurnEnd::Failed(reason) => Some(format!("The turn failed: {}", reason.trim())),
        };
        if self.cut {
            answer.push_str("\n\n_The answer was longer; the rest is in the session._");
        }
        if let Some(after) = after {
            answer.push_str("\n\n");
            answer.push_str(&after);
        }
        pieces(&answer, MESSAGE_LIMIT)
    }
}

/// One line of a status: a mark and words, the words cut to [`LINE_MOST`] characters.
fn line(text: &mut Text, mark: &str, words: &str) {
    let first = words.lines().next().unwrap_or_default();
    let mut shown: String = first.chars().take(LINE_MOST).collect();
    if shown.len() < first.len() {
        shown.push('…');
    }
    text.html.push('\n');
    text.html.push_str(mark);
    text.html.push(' ');
    escape_into(&shown, &mut text.html);
    text.plain.push('\n');
    text.plain.push_str(mark);
    text.plain.push(' ');
    text.plain.push_str(&shown);
}
