//! The I/O the core asks for and hears about beyond clients, harnesses and the store: bounded reads,
//! git, the files' changes, terminals, watches, the account, the devices, speaking, the MCP bridge and a
//! harness's program asked for its usage. Each family's calls and answers are a file here, carried
//! by [`Input`](crate::Input) and [`Effect`](crate::Effect).

mod account;
mod ask;
mod computer;
mod daemon_facts;
mod devices;
mod ended;
mod files;
mod files_call;
mod find;
mod git;
mod harness_change;
mod machine_facts;
mod mcp;
mod screens;
mod terminal;
mod voice;
mod watch;

pub use account::{AccountAnswer, AccountAsk, TrustAsk};
pub use ask::{ASK_LINES, Ask, AskCall, AskFailure, Conversation, Heard};
pub use computer::{ComponentHello, ComputerCall, ComputerEvent};
pub use daemon_facts::{DaemonFacts, LogAsk, LogTail};
pub use devices::{DevicesAnswer, DevicesAsk};
pub use ended::Ended;
pub use files::{FolderRead, Print, ProjectRead, ReadAnswer, ReadCall, RootKind};
pub use files_call::{FileRead, FilesCall, FilesDone, FilesFailure, FilesOp, ReadSlice};
pub use find::{FindAsk, Found};
pub use git::{GitAnswer, GitCall, GitDone, GitFailure, GitMaking, GitOp, GitPaths};
pub use harness_change::{ChangeFailure, HarnessChange};
pub use machine_facts::MachineFacts;
pub use mcp::{McpCall, McpCallId, McpReply};
pub use screens::{ScreensAnswer, ScreensAsk};
pub use terminal::Typing;
pub use terminal::{Bytes, Foreground, TerminalCall, TerminalEvent, TerminalOpen, TerminalSize};
pub use voice::{
    VoiceCall, VoiceEvent, VoiceFound, VoiceItem, VoicePackFound, VoicePiece, VoiceSpeechFound,
};
pub use watch::{ListingCall, WatchCall, WatchEvent};
