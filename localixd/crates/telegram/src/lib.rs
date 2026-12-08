//! One Telegram bot's channel, layer 1 and sans-IO (AGENTS.md R2, P1): what a bot does for its
//! owner as a state machine, the Bot API's HTTPS and the daemon's sessions left to the shell.
//! It is a client of the daemon, as the desktop is: the core does not know it, and it knows
//! the core only by the intents it names ([`Effect::Prompt`], [`Effect::Cancel`],
//! [`Effect::Answer`], [`Effect::NewSession`]).
//!
//! What it decides: the pairing (a one-time code, good for 10 minutes, that only the owner's
//! `/start <code>` in a private chat answers; strangers turned away after), the long poll's
//! offset, which topic of the private chat is which session, a turn drawn as one status message
//! edited at most once a second and its answer as messages cut at 4096 characters
//! ([`split`]), Markdown printed as Telegram's HTML ([`markdown`]), permission requests as
//! buttons whose data is versioned and short ([`Data`]), the commands, and a 429's wait held
//! over every send to the chat. Every wait is a due moment ([`Channel::next_due`], E5).

mod callback;
mod channel;
mod ids;
mod inline;
mod io;
pub mod markdown;
mod outbox;
mod outcome;
mod pairing;
mod press;
mod route;
pub mod split;
mod turn;
mod update;

pub use callback::{DATA_MOST, Data, SHORTS_MOST};
pub use channel::Channel;
pub use ids::{
    CODE_MOST, CallId, CallbackId, ChatId, MessageId, NewRequest, OptionId, PairingCode,
    PairingCodeError, RequestId, ThreadId, ToolId, UserId,
};
pub use io::{
    AgentEvent, Api, BotCommand, Button, Effect, Input, Keyboard, Note, OptionKind, Outcome,
    PairingState, Permission, PermissionOption, PlanItem, PlanState, SessionItem, Settings,
    TurnEnd,
};
pub use pairing::{Paired, Waiting};
pub use press::{EXPIRED, OPTIONS_MOST};
pub use route::{COMMANDS, LISTED_MOST, PRIVATE};
pub use split::{MESSAGE_LIMIT, Text};
pub use turn::{ANSWER_MOST, TOOL_LINES_MOST};
pub use update::{Callback, DecodeError, Message, Update, UpdateKind, decode, update_id};
