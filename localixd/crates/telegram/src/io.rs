//! The channel's edge: its settings, the inputs the shell feeds it (Telegram's answers, the agent's
//! side of a session, the moment) and the effects it asks for (Bot API calls, a session's
//! intents, the pairing's state, lines for the log).

use std::time::Duration;

use localixd_contracts::ids::SessionId;
use localixd_contracts::time::Now;

use crate::ids::{
    CallId, CallbackId, ChatId, MessageId, NewRequest, OptionId, PairingCode, RequestId, ThreadId,
    ToolId, UserId,
};
use crate::split::Text;

/// What a channel is opened with; [`Settings::default`] is what the plan says.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Settings {
    /// How long a pairing code is good for (10 minutes).
    pub pairing: Duration,
    /// The least time between two edits of a turn's status message (1 s).
    pub edit_gap: Duration,
    /// The wait before polling again after a poll failed (5 s).
    pub poll_retry: Duration,
    /// How many of the last tool calls a status shows (5).
    pub tool_lines: usize,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            pairing: Duration::from_secs(600),
            edit_gap: Duration::from_secs(1),
            poll_retry: Duration::from_secs(5),
            tool_lines: 5,
        }
    }
}

/// One event for the channel, with the moment it happened passed beside it.
#[derive(Debug, Clone, PartialEq)]
pub enum Input {
    /// Wait for the owner's `/start <code>` until the pairing's time is up.
    Pair(PairingCode),
    /// The items of a `getUpdates` answer's `result`.
    Updates(Vec<serde_json::Value>),
    /// The poll asked for did not answer (a network error, a 5xx).
    PollFailed,
    /// A call the channel asked for ended.
    Done {
        /// The call.
        call: CallId,
        /// How.
        outcome: Outcome,
    },
    /// The session asked for with [`Effect::NewSession`] is open.
    SessionOpened {
        /// The ask.
        request: NewRequest,
        /// The daemon's id of the new session.
        session: SessionId,
    },
    /// The session asked for could not be opened.
    SessionFailed {
        /// The ask.
        request: NewRequest,
        /// Why, in words a person reads.
        reason: String,
    },
    /// The answer to [`Effect::ListSessions`]: the latest sessions, newest first.
    Sessions(Vec<SessionItem>),
    /// What the agent did in a session.
    Agent {
        /// The session.
        session: SessionId,
        /// What.
        event: AgentEvent,
    },
    /// The moment [`crate::Channel::next_due`] named has come (or any later one).
    Due,
}

/// How a Bot API call ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    /// A message was sent: its id.
    Sent(MessageId),
    /// A topic was made: its id.
    Topic(ThreadId),
    /// Done, nothing to report.
    Done,
    /// 429: nothing more to this chat until `retry_after` has passed.
    Flood {
        /// Telegram's `parameters.retry_after`.
        retry_after: Duration,
    },
    /// Refused or failed for good (after the shell's plain-text retry), with why.
    Failed(String),
}

/// A session the person may open from `/sessions`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SessionItem {
    /// The session.
    pub session: SessionId,
    /// Its title, as people see it.
    pub title: String,
}

/// What the agent did in a turn of a session.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AgentEvent {
    /// A piece of the answer's text, in Markdown.
    Text(String),
    /// A tool call started.
    ToolStarted {
        /// Its id.
        tool: ToolId,
        /// Its title.
        title: String,
    },
    /// A tool call ended.
    ToolEnded {
        /// Its id.
        tool: ToolId,
        /// Whether it failed.
        failed: bool,
    },
    /// The plan, whole, as it stands now.
    Plan(Vec<PlanItem>),
    /// The agent asks to be allowed something.
    Permission(Permission),
    /// The turn ended.
    TurnEnded(TurnEnd),
}

/// One step of a plan.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlanItem {
    /// What it is.
    pub text: String,
    /// Where it stands.
    pub state: PlanState,
}

/// Where a plan's step stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlanState {
    /// Not started.
    Pending,
    /// Being done.
    Active,
    /// Done.
    Done,
}

/// A permission request: what the agent asks and the options it offers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Permission {
    /// The request, to answer it by.
    pub request: RequestId,
    /// What is asked (the tool call's title).
    pub title: String,
    /// The options, in the agent's order.
    pub options: Vec<PermissionOption>,
}

/// One option of a permission request.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PermissionOption {
    /// Its id, to answer with.
    pub id: OptionId,
    /// Its words, on the button.
    pub name: String,
    /// What kind of answer it is.
    pub kind: OptionKind,
}

/// ACP's kinds of permission options.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OptionKind {
    /// Allow this once.
    AllowOnce,
    /// Allow this and its like from now on.
    AllowAlways,
    /// Refuse this once.
    RejectOnce,
    /// Refuse this and its like from now on.
    RejectAlways,
}

/// How a turn ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TurnEnd {
    /// The agent finished.
    Ended,
    /// It was cancelled.
    Cancelled,
    /// It failed, with why.
    Failed(String),
}

/// What the channel asks the shell to do, in order.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Effect {
    /// Long-poll `getUpdates` from `offset` and feed the answer as [`Input::Updates`].
    Poll {
        /// `offset`: one past the last update seen, `None` before the first.
        offset: Option<u64>,
    },
    /// Make a Bot API call and feed its end as [`Input::Done`].
    Call {
        /// Names the call's outcome.
        call: CallId,
        /// The call.
        api: Api,
    },
    /// Say how the pairing stands (`telegram/state`).
    State(PairingState),
    /// Start a new session for the topic `thread`, answered by [`Input::SessionOpened`].
    NewSession {
        /// Names the answer.
        request: NewRequest,
        /// The topic it is drawn in.
        thread: ThreadId,
    },
    /// Send the person's words to a session as a prompt.
    Prompt {
        /// The session.
        session: SessionId,
        /// The words.
        text: String,
    },
    /// Cancel the session's running turn (`session/cancel`).
    Cancel {
        /// The session.
        session: SessionId,
    },
    /// Answer a permission request with an option.
    Answer {
        /// The session.
        session: SessionId,
        /// The request.
        request: RequestId,
        /// The option chosen.
        option: OptionId,
    },
    /// List the latest sessions, answered by [`Input::Sessions`].
    ListSessions,
    /// Watch an existing session: its turns are drawn in its topic from now on.
    Open {
        /// The session.
        session: SessionId,
    },
    /// The topic `thread` is the session's: keep it, to give it back to a channel made anew.
    Topic {
        /// The topic.
        thread: ThreadId,
        /// The session.
        session: SessionId,
    },
    /// A line for the daemon's log: ids and reasons, never a person's words (S7).
    Note(Note),
}

/// A Bot API call.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Api {
    /// `sendMessage` with `parse_mode: "HTML"`.
    SendMessage {
        /// The chat.
        chat: ChatId,
        /// The topic, or the General.
        thread: Option<ThreadId>,
        /// The text.
        text: Text,
        /// Its buttons.
        keyboard: Option<Keyboard>,
    },
    /// `editMessageText`, the buttons replaced by `keyboard` (none when `None`).
    EditMessage {
        /// The chat.
        chat: ChatId,
        /// The message.
        message: MessageId,
        /// The new text.
        text: Text,
        /// The new buttons.
        keyboard: Option<Keyboard>,
    },
    /// `deleteMessage`.
    DeleteMessage {
        /// The chat.
        chat: ChatId,
        /// The message.
        message: MessageId,
    },
    /// `answerCallbackQuery`, with words shown to who pressed.
    AnswerCallbackQuery {
        /// The query.
        callback: CallbackId,
        /// The words, if any.
        text: Option<String>,
    },
    /// `createForumTopic` in the private chat.
    CreateForumTopic {
        /// The chat.
        chat: ChatId,
        /// The topic's name (1 to 128 characters).
        name: String,
    },
    /// `setMyCommands`, the menu of commands.
    SetMyCommands {
        /// The commands.
        commands: Vec<BotCommand>,
    },
}

/// Inline buttons, in rows.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Keyboard {
    /// The rows, top first.
    pub rows: Vec<Vec<Button>>,
}

/// An inline button.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Button {
    /// Its words.
    pub text: String,
    /// Its `callback_data` ([`crate::Data`]).
    pub data: String,
}

/// A command in the bot's menu.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BotCommand {
    /// The command without its slash.
    pub command: &'static str,
    /// What it does.
    pub description: &'static str,
}

/// How the pairing stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PairingState {
    /// Waiting for `/start <code>` until `until`.
    Waiting {
        /// When the code stops being good.
        until: Now,
    },
    /// Paired with this person in this chat.
    Paired {
        /// The person.
        user: UserId,
        /// Their private chat with the bot.
        chat: ChatId,
    },
    /// The code's time ran out with no pairing.
    Expired,
}

/// A line for the log.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Note {
    /// An update that could not be read and was passed by, with its number when it had one;
    /// not why, since serde's words can quote what the person wrote (S7).
    Undecodable {
        /// `update_id`.
        update: Option<u64>,
    },
    /// A call failed for good.
    CallFailed {
        /// The call.
        call: CallId,
        /// Why.
        reason: String,
    },
    /// Telegram asked to wait (429) this long.
    Flood {
        /// The wait.
        retry_after: Duration,
    },
    /// A stranger wrote or pressed and was turned away.
    Stranger {
        /// Their chat.
        chat: ChatId,
    },
}
