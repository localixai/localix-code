//! The daemon's protocol number and its `_meta` keys with the shape under each. Only the daemon
//! writes keys under `ai.localix/`; the boundary cuts them from what harnesses and clients send
//! (D4). The one key both sides write is [`PROTOCOL`], the extension's advertisement in each
//! side's `initialize` capabilities.

mod kind;
mod origin;
mod outdated;
mod times;
mod turn;

use serde::{Deserialize, Serialize};

use crate::access::DeviceGrant;
use crate::ext::harnesses::HarnessSummary;
use crate::ids::{HarnessId, SessionId};
use crate::stream::Cursor;
use crate::wire::{Count, False, Meta, True, Whole, present};

pub use kind::{KindMeta, SessionKind};
pub use origin::{OriginMeta, SessionOrigin};
pub use outdated::{OutdatedIdle, OutdatedMeta};
pub use times::TimesMeta;
pub use turn::{TurnConfidence, TurnEnded, TurnMeta, TurnSource, TurnState, TurnStop, WaitingFor};

/// Raised by any change a client must follow. A value added to an open enum or tagged union of
/// what a client receives is not such a change (ACP: new capabilities and variants are not
/// breaking), nor is a new method or a new optional field: 5 is the first number whose clients
/// read every one of them open, so a client of 4 is told to update rather than refusing a newer
/// daemon's answer. A raise keeps [`OLDEST_CLIENT_PROTOCOL`] where it was for at least one
/// release, and the daemon's version rises with it (`scripts/version-check`).
pub const LOCALIX_PROTOCOL: u32 = 7;

/// The oldest protocol whose clients this daemon still serves: a connection whose client says a
/// number from here to [`LOCALIX_PROTOCOL`] is spoken to in that number ([`spoken`]), so a newer
/// daemon never turns away a client it has not dropped. It never passes the protocol of the
/// release before (`scripts/version-check`), and never goes below 5, the first number read open.
pub const OLDEST_CLIENT_PROTOCOL: u32 = 5;

// The window is never empty and never reaches below 5, the first number whose clients read open.
const _: () = assert!(OLDEST_CLIENT_PROTOCOL >= 5 && OLDEST_CLIENT_PROTOCOL <= LOCALIX_PROTOCOL);

/// What every method and notification of the extension is named with (`_ai.localix/...`).
pub const METHOD_PREFIX: &str = "_ai.localix/";

/// The extension's advertisement: the key under `capabilities._meta` of `initialize` (v1:
/// `agentCapabilities._meta` and `clientCapabilities._meta`), holding the [`LOCALIX_PROTOCOL`] the
/// side speaks. Both sides advertise under this one key, as ACP asks of an extension that spans
/// capability groups ("Use `capabilities._meta` for standalone extensions", "Both sides advertise
/// an extension under the same namespaced key", <https://agentclientprotocol.com/protocol/v2/draft/extensibility>;
/// v1: "Implementations SHOULD use the `_meta` field in capability objects to advertise support
/// for extensions and their methods", <https://agentclientprotocol.com/protocol/extensibility>).
/// The daemon sends a client the extension's notifications and requests only when that client
/// advertised it ("Implementations MUST NOT infer peer support from their own schema selection",
/// same v2 page); a client calls our methods whether or not it advertised.
pub const PROTOCOL: &str = "ai.localix/protocol";

/// The `initialize` result's key: the daemon's version, protocol, harnesses and the device's
/// grant. It stays on the result's own `_meta`, not under the capabilities: it is what the daemon
/// says of itself and this device, data rather than an advertisement of support.
pub const DAEMON: &str = "ai.localix/daemon";
/// The key of the harness a session runs in, or a `session/new` picks.
pub const HARNESS: &str = "ai.localix/harness";
/// A `session/update` notification's place in its session's stream: `<epoch>:<seq>`.
pub const CURSOR: &str = "ai.localix/cursor";
/// When the daemon first saw an update, in milliseconds since the Unix epoch.
pub const AT: &str = "ai.localix/at";

/// Every key of ours in `_meta`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum MetaKey {
    /// [`DaemonMeta`] on the `initialize` result.
    Daemon,
    /// [`ProtocolMeta`] under `capabilities._meta` of `initialize`, both ways ([`PROTOCOL`]).
    Protocol,
    /// [`HarnessMeta`] on a session, [`HarnessPick`] on `session/new` and `session/options`, on
    /// a sign-in call passed through to a harness and on the `auth/status_update` it says.
    Harness,
    /// [`SubagentMeta`] on an update made by or launching a subagent.
    Subagent,
    /// A [`Cursor`] on every update sent to a watcher, and `replay_complete`.
    Cursor,
    /// [`AtMeta`] on every numbered update.
    At,
    /// `false` ([`False`]) on a mode value under which the agent acts without asking.
    Approvals,
    /// [`ProviderMeta`] on a model of a harness that groups its own models by provider.
    Provider,
    /// [`TurnMeta`] on each `session/list` entry.
    Turn,
    /// [`PromptMeta`] on a `user_message` echoed live.
    Prompt,
    /// [`crate::stream::HistoryMeta`] on the `replay_complete` of a tail.
    History,
    /// [`crate::stream::PageMeta`] on the answer to a `session/resume` that asked for a page.
    Page,
    /// [`PlaceMeta`] in every session update the daemon sends.
    Place,
    /// [`ListMeta`] on a `session/list` result.
    List,
    /// [`TerminalsMeta`] under a v1 client's `clientCapabilities._meta`.
    Terminals,
    /// [`StateMeta`] under a v1 client's `clientCapabilities._meta`.
    State,
    /// [`OutdatedMeta`] on the `initialize` result an `acp` carries from an older `serve` it kept.
    Outdated,
    /// [`OriginMeta`] on each `session/list` entry.
    Origin,
    /// [`SessionKind`] on `session/new`, [`KindMeta`] on the answer of one that is no chat.
    Kind,
    /// [`CallerMeta`] on an `mcp/message` relayed for `_ai.localix/browser/call`.
    Caller,
    /// [`EveryChatMeta`] on an `acp` server a client declares.
    EveryChat,
    /// [`LeftMeta`] on a step's update whose heavy parts stay with the daemon.
    Left,
    /// [`TimesMeta`] on each `session/list` entry.
    Times,
    /// [`ChatMeta`] on a question a subagent asks in a session of its own.
    Chat,
    /// [`SessionMeta`] on an update of older history that is a subagent's.
    Session,
    /// [`crate::ext::queue::Queue`] on the answer to a `session/resume`, when prompts wait.
    Queue,
}

impl MetaKey {
    /// Every key, in the contract's order (`META`).
    pub const ALL: [Self; 26] = [
        Self::Harness,
        Self::Daemon,
        Self::Protocol,
        Self::Subagent,
        Self::Cursor,
        Self::At,
        Self::Approvals,
        Self::Provider,
        Self::Turn,
        Self::Prompt,
        Self::History,
        Self::Page,
        Self::Place,
        Self::List,
        Self::Terminals,
        Self::State,
        Self::Outdated,
        Self::Origin,
        Self::Caller,
        Self::EveryChat,
        Self::Left,
        Self::Times,
        Self::Chat,
        Self::Session,
        Self::Queue,
        Self::Kind,
    ];

    /// The key as `_meta` holds it.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Daemon => DAEMON,
            Self::Protocol => PROTOCOL,
            Self::Harness => HARNESS,
            Self::Subagent => "ai.localix/subagent",
            Self::Cursor => CURSOR,
            Self::At => AT,
            Self::Approvals => "ai.localix/approvals",
            Self::Provider => "ai.localix/provider",
            Self::Turn => "ai.localix/turn",
            Self::Prompt => "ai.localix/prompt",
            Self::History => "ai.localix/history",
            Self::Page => "ai.localix/page",
            Self::Place => "ai.localix/place",
            Self::List => "ai.localix/list",
            Self::Terminals => "ai.localix/terminals",
            Self::State => "ai.localix/state",
            Self::Outdated => "ai.localix/outdated",
            Self::Origin => "ai.localix/origin",
            Self::Caller => "ai.localix/caller",
            Self::EveryChat => "ai.localix/everyChat",
            Self::Left => "ai.localix/left",
            Self::Times => "ai.localix/times",
            Self::Chat => "ai.localix/chat",
            Self::Session => "ai.localix/session",
            Self::Queue => "ai.localix/queue",
            Self::Kind => "ai.localix/kind",
        }
    }
}

/// `ai.localix/daemon`'s `protocol`: a whole number from 1.
pub type ProtocolNumber = Whole<1, { crate::wire::MAX_SAFE }>;

/// `ai.localix/protocol` under `capabilities._meta`: the [`LOCALIX_PROTOCOL`] the side speaks.
pub type ProtocolMeta = ProtocolNumber;

/// The `_meta` of a capabilities object that advertises the extension: [`PROTOCOL`] with this
/// build's [`LOCALIX_PROTOCOL`]. The daemon's `initialize` answer carries it, and so does every
/// client of ours that takes the extension's notifications.
#[must_use]
pub fn advertisement() -> Meta {
    advertisement_of(LOCALIX_PROTOCOL)
}

/// [`advertisement`] for a connection that speaks `protocol` ([`spoken`]).
#[must_use]
pub fn advertisement_of(protocol: u32) -> Meta {
    let mut meta = Meta::with_capacity(1);
    meta.insert(PROTOCOL.to_owned(), protocol.into());
    meta
}

/// The protocol a connection speaks, from what its client advertised: the client's number while
/// the daemon serves it ([`OLDEST_CLIENT_PROTOCOL`] to [`LOCALIX_PROTOCOL`]); else, and for a
/// client that said none, the daemon's own, from which the client learns which side is behind.
#[must_use]
pub fn spoken(client: Option<ProtocolMeta>) -> u32 {
    client
        .and_then(|number| u32::try_from(u64::from(number)).ok())
        .filter(|number| (OLDEST_CLIENT_PROTOCOL..=LOCALIX_PROTOCOL).contains(number))
        .unwrap_or(LOCALIX_PROTOCOL)
}

/// The protocol a peer's capabilities `_meta` advertises, if it does: [`PROTOCOL`] holding a
/// [`ProtocolMeta`]. Any other value under the key advertises nothing, so the peer is spoken to
/// in plain ACP. A number other than ours still advertises the extension: the peer reads the
/// daemon's number from its answer and decides whether the two work together.
#[must_use]
pub fn advertised(meta: Option<&Meta>) -> Option<ProtocolMeta> {
    let value = meta?.get(PROTOCOL)?;
    ProtocolMeta::deserialize(value).ok()
}

/// `ai.localix/daemon` on the `initialize` result: the daemon's version and protocol, every
/// harness, what this connection's device was granted, and whether it offers the machine's
/// browser.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct DaemonMeta {
    /// The daemon's version.
    pub version: String,
    /// Its [`LOCALIX_PROTOCOL`].
    pub protocol: ProtocolNumber,
    /// Every harness.
    pub harnesses: Vec<HarnessSummary>,
    /// What this connection's device was granted.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub access: Option<DeviceGrant>,
    /// The daemon offers the machine's browser (`_ai.localix/browser/*`); absent from a daemon
    /// that offers none.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub browser: Option<True>,
    /// This machine's device id (`ext::machines::MachineId`, of its device key): with a project's
    /// or a task's id, what names it across the person's machines, the same to a client on the
    /// machine and one through the relay. Absent while the machine has no device key.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub machine: Option<crate::ext::machines::MachineId>,
    /// What the daemon takes of devices beyond protocol 5: absent for a client that speaks 5.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub devices: Option<DaemonDevices>,
}

/// `devices` of [`DaemonMeta`]: the daemon gives a device of the account a role from a client
/// (`_ai.localix/trust/approve`'s `grant`, `_ai.localix/devices/set`), and lists one with none.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct DaemonDevices {
    /// Always `true`.
    pub roles: True,
}

/// `ai.localix/harness` on a session and each `session/list` entry: the harness it runs in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct HarnessMeta {
    /// Its id.
    pub id: HarnessId,
    /// Its name, to show.
    pub name: String,
}

/// `ai.localix/harness` on `session/new` and `session/options` params: the harness asked for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct HarnessPick {
    /// Its id.
    pub id: HarnessId,
}

/// `ai.localix/provider` on a model of the daemon's model select whose harness groups its own
/// models (by the provider that serves each): the group it came in. The model's `name` keeps the
/// group's name in front (`Acme · Model 2`) for a client that does not read this.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ProviderMeta {
    /// The harness's own id of the group (`acme`).
    pub id: String,
    /// The group's name, to show (`Acme`).
    pub name: String,
    /// The model's own name, without the group's in front.
    pub model: String,
}

/// `ai.localix/list` on a `session/list` result: where the list stood when it was read, and the
/// harnesses whose sessions are still being read for the first time.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ListMeta {
    /// The list's place.
    pub cursor: Cursor,
    /// Some harnesses are still being read.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub partial: Option<True>,
    /// Which.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub pending: Option<Vec<HarnessId>>,
}

/// `ai.localix/prompt` on the `user_message` of a prompt sent with an `idempotencyKey`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
#[serde(rename_all = "camelCase")]
pub struct PromptMeta {
    /// The key the client sent.
    pub idempotency_key: String,
}

/// `ai.localix/place` in every session update the daemon sends: the turn it belongs to and, on
/// what the agent said or did, the answer. Ids are opaque, given once and the same wherever
/// the update is sent again.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct PlaceMeta {
    /// The turn.
    pub turn: String,
    /// The answer.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub answer: Option<String>,
}

/// A subagent's launch, as the update that launches it names it.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct SubagentLaunch {
    /// What the harness calls the subagent.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub name: Option<String>,
}

crate::wire::text!(
    /// A tool call's id that launched a subagent.
    LaunchId,
    "a launch id",
    crate::wire::non_empty
);

crate::wire::text!(
    /// A subagent's own session, by the harness's id of it.
    SubagentSession,
    "a subagent's session id",
    crate::wire::non_empty
);

/// `ai.localix/subagent` on an update made by or launching a subagent the harness runs.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct SubagentMeta {
    /// The launch the update belongs to.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub parent: Option<LaunchId>,
    /// This update launches a subagent.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub launch: Option<SubagentLaunch>,
    /// The subagent's report.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub report: Option<String>,
    /// It runs in the background.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub background: Option<True>,
}

/// `ai.localix/at`: when the daemon first saw an update, in milliseconds since the epoch.
pub type AtMeta = Count;

/// `ai.localix/left`: how many bytes of a step's update stay with the daemon.
pub type LeftMeta = Count;
/// `ai.localix/chat` on the params of a `session/request_permission` or an `elicitation/create` a
/// subagent asks in a session of its own: the chat it works in, whose watchers the question is put
/// to. The question's `sessionId` stays the subagent's.
pub type ChatMeta = SessionId;
/// `ai.localix/session` on an update of `_ai.localix/session/history` that is not the chat's own:
/// the subagent's session it is of, as a `session/update` names it in its `sessionId`.
pub type SessionMeta = SubagentSession;
/// `ai.localix/caller` on an `mcp/message` the daemon relays for `_ai.localix/browser/call`: the
/// calling connection's number, the same for each of its calls and another for every other
/// connection in the daemon's run, so the browser keeps each caller's tabs apart.
pub type CallerMeta = Count;
/// `ai.localix/everyChat` on an `acp` server of `mcpServers`: `true` when the machine's own client
/// serves it to every chat here, those started from another device too. The daemon then asks that
/// client for any chat's server of the name, under the id `<name>/<chat>`.
pub type EveryChatMeta = True;
/// `ai.localix/approvals` on a mode value: `false` when the agent acts without asking under it.
pub type ApprovalsMeta = False;
/// `ai.localix/terminals` under a v1 client's `clientCapabilities._meta` (`{}`): it takes a
/// command's output as `_ai.localix/session/terminal` and keeps a tool call's `terminal` item,
/// which v1 cannot say otherwise (D3). A v2 client has them as ACP's own updates.
pub type TerminalsMeta = Meta;
/// `ai.localix/state` under a v1 client's `clientCapabilities._meta` (`{}`): it takes each ACP v2
/// `state_update` (what runs in the foreground and in the background) as
/// `_ai.localix/session/state`, which v1 cannot say otherwise (D3). A v2 client has them as ACP's
/// own updates.
pub type StateMeta = Meta;

crate::wire::objects!(
    DaemonMeta,
    DaemonDevices,
    HarnessMeta,
    HarnessPick,
    ProviderMeta,
    ListMeta,
    PromptMeta,
    PlaceMeta,
    SubagentLaunch,
    SubagentMeta,
);
