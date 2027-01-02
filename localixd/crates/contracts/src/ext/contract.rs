//! The whole contract as one walk, in the order and with the names of the exported schema: every
//! method both ways, every notification, every `_meta` key with its shape, the shapes named on
//! their own, and the `data` of our error codes. A checker visits it with its own [`Visit`] (the
//! schema test does), so nothing is listed twice.

use crate::access::{ACCESS_REFUSED, AccessRefusal, Decision, DeviceGrant};
use crate::ext::account::{AuthAttempt, AuthEnded, LocalixAccount};
use crate::ext::apps::{AppMeta, SessionApp};
use crate::ext::asked::AccessAsk;
use crate::ext::browser::{BrowserRefusal, NO_BROWSER};
use crate::ext::computer::{COMPUTER_REFUSED, ComputerRefusal};
use crate::ext::daemon::LogEntry;
use crate::ext::git::{GIT_REFUSED, GitRefusal};
use crate::ext::harnesses::{HarnessDetail, HarnessSummary};
use crate::ext::machines::AccountMachine;
use crate::ext::manage::RegistryAgent;
use crate::ext::methods::{Call, Shape, each_method};
use crate::ext::notifications::{Notify, VoiceAudioNote, each_notification};
use crate::ext::projects::Project;
use crate::ext::queue::{Queue, QueueError, QueueHeld, QueuedPrompt, QueuedState};
use crate::ext::screens::ScreenDevice;
use crate::ext::sessions::SessionEntry;
use crate::ext::setups::{ScreenProblem, ScreenSetup, SetupAct, SetupLicense, SetupStep};
use crate::ext::sign_in::HarnessAuthMethod;
use crate::ext::speech::{VoiceModel, VoiceSpeech};
use crate::ext::terminal_events::{TerminalForeground, TerminalStatus};
use crate::ext::terminal_frame::{
    TerminalColor, TerminalColors, TerminalColumns, TerminalCursor, TerminalFound, TerminalLine,
    TerminalMark, TerminalScroll, TerminalSpan, TerminalStyle,
};
use crate::ext::terminal_input::{TerminalInput, TerminalMods};
use crate::ext::terminal_read::{TerminalTextFrom, TerminalWaitFor};
use crate::ext::terminal_view::{TerminalFind, TerminalSelect};
use crate::ext::terminals::{
    TERMINALS_FULL, TerminalEnd, TerminalEntry, TerminalEnvVar, TerminalSource, TerminalsFull,
};
use crate::ext::trust::{TrustDevice, TrustEnrollKey, TrustJoining, TrustRequest, TrustState};
use crate::ext::usage::HarnessUsage;
use crate::ext::voice::{VoiceFault, VoiceLanguage, VoicePack, VoiceStand, VoiceState};
use crate::ext::work::{
    WORK_CONFLICT, WorkActor, WorkColumn, WorkConflict, WorkEntry, WorkGone, WorkProject,
    WorkResource, WorkStepEntry,
};
use crate::meta::{
    ApprovalsMeta, AtMeta, CallerMeta, ChatMeta, DaemonMeta, EveryChatMeta, HarnessMeta,
    HarnessPick, KindMeta, LeftMeta, ListMeta, MetaKey, OriginMeta, OutdatedMeta, PlaceMeta,
    ProductKey, ProductMeta, PromptMeta, ProtocolMeta, ProviderMeta, SessionKind, SessionMeta,
    StateMeta, SubagentMeta, TerminalsMeta, TimesMeta, TurnEnded, TurnMeta,
};
use crate::stream::{Cursor, HistoryMeta, PageMeta};
use crate::wire::{Open, OpenKind};

/// What a walk of the contract is shown, one call per piece.
pub trait Visit {
    /// A method a client calls on the daemon.
    fn method<M: Call>(&mut self);
    /// A method the daemon calls on a client.
    fn client_method<M: Call>(&mut self);
    /// A notification the daemon sends.
    fn notification<N: Notify>(&mut self);
    /// A notification a client sends the daemon.
    fn client_notification<N: Notify>(&mut self);
    /// The shape `T`, named `def`, under the `_meta` key `key`.
    fn meta<T: Shape>(&mut self, key: MetaKey, def: &'static str);
    /// A shape named on its own, `def`, that others refer to.
    fn shape<T: Shape>(&mut self, def: &'static str);
    /// The `data` of the error code `code`, named `def`.
    fn error<T: Shape>(&mut self, code: i32, def: &'static str);
}

/// The work's shapes named on their own, in the contract's order.
fn work_shapes(visit: &mut impl Visit) {
    visit.shape::<WorkEntry>("WorkEntry");
    visit.shape::<WorkGone>("WorkGone");
    visit.shape::<WorkResource>("WorkResource");
    visit.shape::<OpenKind<WorkResource>>("WorkEntryResource");
    visit.shape::<WorkProject>("WorkProject");
    visit.shape::<WorkStepEntry>("WorkStepEntry");
    visit.shape::<WorkActor>("WorkActor");
    visit.shape::<OpenKind<WorkActor>>("WorkEntryActor");
    visit.shape::<WorkColumn>("WorkColumn");
    visit.shape::<Open<WorkColumn>>("WorkEntryColumn");
}

/// Shows `visit` the whole contract.
pub fn visit(visit: &mut impl Visit) {
    visit.shape::<HarnessSummary>("HarnessSummary");
    visit.shape::<HarnessDetail>("HarnessDetail");
    visit.shape::<HarnessAuthMethod>("HarnessAuthMethod");
    visit.shape::<RegistryAgent>("RegistryAgent");
    visit.shape::<Open<Decision>>("Decision");
    visit.shape::<DeviceGrant>("DeviceGrant");
    visit.shape::<AccessRefusal>("AccessRefusal");
    visit.shape::<GitRefusal>("GitRefusal");
    visit.shape::<BrowserRefusal>("BrowserRefusal");
    visit.shape::<HarnessUsage>("HarnessUsage");
    visit.shape::<Project>("Project");
    work_shapes(visit);
    visit.shape::<SessionEntry>("SessionEntry");
    visit.shape::<SessionApp>("SessionApp");
    visit.shape::<QueuedPrompt>("QueuedPrompt");
    visit.shape::<Open<QueuedState>>("QueuedState");
    visit.shape::<QueueHeld>("QueueHeld");
    visit.shape::<QueueError>("QueueError");
    visit.shape::<TerminalSource>("TerminalSource");
    visit.shape::<TerminalEnvVar>("TerminalEnvVar");
    visit.shape::<OpenKind<TerminalSource>>("TerminalEntrySource");
    visit.shape::<TerminalEnd>("TerminalEnd");
    visit.shape::<TerminalEntry>("TerminalEntry");
    visit.shape::<TerminalInput>("TerminalInput");
    visit.shape::<TerminalMods>("TerminalMods");
    visit.shape::<TerminalSelect>("TerminalSelect");
    visit.shape::<TerminalFind>("TerminalFind");
    visit.shape::<TerminalTextFrom>("TerminalTextFrom");
    visit.shape::<TerminalWaitFor>("TerminalWaitFor");
    visit.shape::<TerminalColor>("TerminalColor");
    visit.shape::<TerminalStyle>("TerminalStyle");
    visit.shape::<TerminalSpan>("TerminalSpan");
    visit.shape::<TerminalLine>("TerminalLine");
    visit.shape::<TerminalColumns>("TerminalColumns");
    visit.shape::<TerminalMark>("TerminalMark");
    visit.shape::<TerminalFound>("TerminalFound");
    visit.shape::<TerminalCursor>("TerminalCursor");
    visit.shape::<TerminalScroll>("TerminalScroll");
    visit.shape::<TerminalColors>("TerminalColors");
    visit.shape::<TerminalStatus>("TerminalStatus");
    visit.shape::<TerminalForeground>("TerminalForeground");
    visit.shape::<OpenKind<LogEntry>>("LogEntry");
    visit.shape::<LocalixAccount>("LocalixAccount");
    visit.shape::<AuthAttempt>("AuthAttempt");
    visit.shape::<AuthEnded>("AuthEnded");
    visit.shape::<AccountMachine>("AccountMachine");
    visit.shape::<ScreenDevice>("ScreenDevice");
    visit.shape::<SetupAct>("SetupAct");
    visit.shape::<SetupStep>("SetupStep");
    visit.shape::<SetupLicense>("SetupLicense");
    visit.shape::<ScreenSetup>("ScreenSetup");
    visit.shape::<ScreenProblem>("ScreenProblem");
    visit.shape::<TrustDevice>("TrustDevice");
    visit.shape::<TrustEnrollKey>("TrustEnrollKey");
    visit.shape::<TrustJoining>("TrustJoining");
    visit.shape::<TrustState>("TrustState");
    visit.shape::<TrustRequest>("TrustRequest");
    visit.shape::<Open<VoiceFault>>("VoiceFault");
    visit.shape::<OpenKind<VoiceStand>>("VoiceStand");
    visit.shape::<VoiceLanguage>("VoiceLanguage");
    visit.shape::<VoicePack>("VoicePack");
    visit.shape::<VoiceModel>("VoiceModel");
    visit.shape::<VoiceSpeech>("VoiceSpeech");
    visit.shape::<VoiceState>("VoiceState");
    each_method(visit);
    visit.client_method::<AccessAsk>();
    each_notification(visit);
    visit.client_notification::<VoiceAudioNote>();
    each_meta(visit);
    visit.error::<AccessRefusal>(ACCESS_REFUSED, "AccessRefusal");
    visit.error::<GitRefusal>(GIT_REFUSED, "GitRefusal");
    visit.error::<BrowserRefusal>(NO_BROWSER, "BrowserRefusal");
    visit.error::<WorkConflict>(WORK_CONFLICT, "WorkConflict");
    visit.error::<ComputerRefusal>(COMPUTER_REFUSED, "ComputerRefusal");
    visit.error::<TerminalsFull>(TERMINALS_FULL, "TerminalsFull");
}

/// Every `_meta` key, at each place it has.
fn each_meta(visit: &mut impl Visit) {
    visit.meta::<DaemonMeta>(MetaKey::Daemon, "DaemonMeta");
    visit.meta::<ProtocolMeta>(MetaKey::Protocol, "ProtocolMeta");
    visit.meta::<HarnessMeta>(MetaKey::Harness, "HarnessMeta");
    visit.meta::<HarnessPick>(MetaKey::Harness, "HarnessPick");
    // The harness a sign-in call is for, and the one an `auth/status_update` came from.
    visit.meta::<HarnessPick>(MetaKey::Harness, "HarnessPick");
    visit.meta::<HarnessPick>(MetaKey::Harness, "HarnessPick");
    visit.meta::<SubagentMeta>(MetaKey::Subagent, "SubagentMeta");
    visit.meta::<Cursor>(MetaKey::Cursor, "Cursor");
    visit.meta::<AtMeta>(MetaKey::At, "At");
    visit.meta::<TurnMeta>(MetaKey::Turn, "TurnMeta");
    visit.shape::<TurnEnded>("TurnEnded");
    visit.meta::<ListMeta>(MetaKey::List, "ListMeta");
    visit.meta::<PromptMeta>(MetaKey::Prompt, "PromptMeta");
    visit.meta::<PlaceMeta>(MetaKey::Place, "PlaceMeta");
    visit.meta::<HistoryMeta>(MetaKey::History, "HistoryMeta");
    visit.meta::<PageMeta>(MetaKey::Page, "PageMeta");
    visit.meta::<ApprovalsMeta>(MetaKey::Approvals, "ApprovalsMeta");
    visit.meta::<ProviderMeta>(MetaKey::Provider, "ProviderMeta");
    visit.meta::<TerminalsMeta>(MetaKey::Terminals, "TerminalsMeta");
    visit.meta::<StateMeta>(MetaKey::State, "StateMeta");
    visit.meta::<OutdatedMeta>(MetaKey::Outdated, "OutdatedMeta");
    visit.meta::<OriginMeta>(MetaKey::Origin, "OriginMeta");
    visit.meta::<LeftMeta>(MetaKey::Left, "Left");
    visit.meta::<TimesMeta>(MetaKey::Times, "TimesMeta");
    visit.meta::<CallerMeta>(MetaKey::Caller, "CallerMeta");
    visit.meta::<EveryChatMeta>(MetaKey::EveryChat, "EveryChatMeta");
    visit.meta::<ChatMeta>(MetaKey::Chat, "ChatMeta");
    visit.meta::<SessionMeta>(MetaKey::Session, "SessionMeta");
    visit.meta::<Queue>(MetaKey::Queue, "Queue");
    visit.meta::<SessionKind>(MetaKey::Kind, "SessionKind");
    visit.meta::<KindMeta>(MetaKey::Kind, "KindMeta");
    visit.meta::<ProductMeta>(MetaKey::Product, "ProductMeta");
    visit.meta::<ProductKey>(MetaKey::Product, "ProductKey");
    visit.meta::<AppMeta>(MetaKey::App, "AppMeta");
}
