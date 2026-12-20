//! `daemon.toml` in the daemon's home: where `localixd serve` listens, the relay it links to, how
//! long a harness process nothing uses keeps running, whether the adapters of the agents on PATH are
//! installed on their own, and whether each agent is asked what it offers before any session. One wire
//! everywhere (ACP over WebSocket); what a client may do is never decided here but by its device in
//! `access.toml`.
//!
//! ```toml
//! [listen]
//! socket = true                 # the Unix socket, for this machine's user (the default)
//! tcp = "127.0.0.1:7787"        # a TCP port too, for browsers and programs; absent: none
//! allowed_origins = ["http://localhost:5173"]  # pages, beyond its own, that may connect
//! # allow = ["192.168.1.0/24"] # who else may reach a network port (this machine always)
//! # insecure = true            # a network port carries tokens in plain ws://; accepted
//! # local = false              # with no tcp: no 127.0.0.1:7787 for pages' own streams
//!
//! [harnesses]
//! idle_minutes = 10             # a harness process nothing uses is stopped after this long
//! adapters = true               # install the ACP adapter of an agent on PATH (the default)
//! learn = true                  # ask each agent its models, modes and commands (the default)
//!
//! [terminals]
//! open = 16                     # terminals running at once (the default)
//! history_lines = 10000         # rows of history each keeps (the default)
//! history_mib = 16              # and the most memory that history takes (the default)
//!
//! [account]
//! issuer = "https://id.localix.ai"  # who signs the person in (the default)
//!
//! [relay]
//! url = "https://code.localix.ai/relay"  # linked to while signed in (the default)
//! enabled = true                     # the default
//! admission = "account"              # every device of the account (the default), or "log"
//! ```
//!
//! The relay's credential is the account's: no token is in this file.
//!
//! `serve`'s flags go over `[listen]`, which goes over the defaults: `--listen` over `tcp`,
//! `--allow` over `allow`, `--origin` added to `allowed_origins`, `--insecure` over `insecure`
//! ([`Listen::decide`]). A `tcp` host is an IP literal or `localhost`. One other machines reach
//! (`0.0.0.0`, `[::]`, a LAN address) is protected mode's: `serve` refuses it unless both `allow`
//! names who may connect and `insecure` accepts that a device's token crosses the network in the
//! clear, until the password login that encrypts the connection comes.

mod account;
mod allow;
mod decide;
mod relay;
mod tcp;
mod terminals;

pub use account::Account;
pub use allow::{Allow, Allowed};
pub use decide::{ListenFlags, ListenPlan, Port, Source, Sources, Unprotected};
pub use relay::Relay;
pub use tcp::{Host, Tcp};
pub use terminals::{Terminals, Within};

use localixd_harness::checked_text;
use localixd_harness::text::{TextError, present};
use serde::{Deserialize, Serialize};

use crate::edit::{fields_of, fresh};
use crate::error::ConfigError;

checked_text!(
    /// A page's origin exactly as a browser sends it: `http(s)://`, a host, an optional port.
    Origin,
    "an origin such as http://localhost:5173",
    |text| {
        let lower = text.to_ascii_lowercase();
        let rest = lower
            .strip_prefix("https://")
            .or_else(|| lower.strip_prefix("http://"));
        rest.is_some_and(|rest| {
            !rest.is_empty()
                && rest.bytes().all(|byte| {
                    byte.is_ascii_lowercase()
                        || byte.is_ascii_digit()
                        || matches!(byte, b'.' | b'[' | b']' | b':' | b'-')
                })
        })
    }
);

const fn yes() -> bool {
    true
}

/// `[listen]`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Listen {
    /// The Unix socket, for this machine's user.
    #[serde(default = "yes")]
    pub socket: bool,
    /// A TCP port too, for browsers and programs.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub tcp: Option<Tcp>,
    /// Pages, beyond its own, that may connect.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub allowed_origins: Vec<Origin>,
    /// Who besides this machine may connect to a port other machines reach.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub allow: Vec<Allowed>,
    /// Whether a port other machines reach may carry tokens in plain ws://.
    #[serde(default, skip_serializing_if = "is_false")]
    pub insecure: bool,
    /// With no `tcp`, whether `127.0.0.1:7787` is listened on for pages' own streams alone
    /// (`docs/link.md`, "The same stream on this machine").
    #[serde(default = "yes", skip_serializing_if = "is_true")]
    pub local: bool,
    /// An address other machines reach (a phone at home, a private network) where only devices'
    /// own end-to-end streams are taken (`docs/link.md`, "The network door"): no token or ticket
    /// crosses it, each stream's handshake is its whole admission. Off unless set.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub door: Option<Tcp>,
}

#[expect(
    clippy::trivially_copy_pass_by_ref,
    reason = "serde's skip_serializing_if passes a reference"
)]
const fn is_true(value: &bool) -> bool {
    *value
}

#[expect(
    clippy::trivially_copy_pass_by_ref,
    reason = "serde's skip_serializing_if passes a reference"
)]
const fn is_false(value: &bool) -> bool {
    !*value
}

impl Default for Listen {
    fn default() -> Self {
        Self {
            socket: true,
            tcp: None,
            allowed_origins: Vec::new(),
            allow: Vec::new(),
            insecure: false,
            local: true,
            door: None,
        }
    }
}

/// How long a harness process nothing uses keeps running, in whole minutes: one minute to a week.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "u32", into = "u32")]
pub struct IdleMinutes(u32);

impl IdleMinutes {
    /// The longest a person may set: a week (S6, every wait is bounded).
    pub const MOST: u32 = 7 * 24 * 60;

    /// The time in milliseconds, as the core counts it.
    #[must_use]
    pub fn millis(self) -> u64 {
        u64::from(self.0).saturating_mul(60_000)
    }
}

impl TryFrom<u32> for IdleMinutes {
    type Error = TextError;

    fn try_from(minutes: u32) -> Result<Self, Self::Error> {
        if (1..=Self::MOST).contains(&minutes) {
            Ok(Self(minutes))
        } else {
            Err(TextError {
                what: "a number of minutes from 1 to 10080 (a week)",
                value: minutes.to_string(),
            })
        }
    }
}

impl From<IdleMinutes> for u32 {
    fn from(minutes: IdleMinutes) -> Self {
        minutes.0
    }
}

/// `[harnesses]`: how the daemon treats the harness processes it starts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Harnesses {
    /// How long a process nothing uses keeps running; absent, the daemon's own (ten minutes).
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub idle_minutes: Option<IdleMinutes>,
    /// Whether the ACP adapter of an agent found on PATH is installed with npm on its own;
    /// absent, it is.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub adapters: Option<bool>,
    /// Whether each agent that can run here is started once, before any session, to be asked
    /// what a session of it would offer (its models, modes and commands); absent, it is.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub learn: Option<bool>,
}

impl Harnesses {
    /// Whether it says nothing: then it is not written.
    #[must_use]
    pub const fn is_empty(&self) -> bool {
        self.idle_minutes.is_none() && self.adapters.is_none() && self.learn.is_none()
    }
}

/// What `daemon.toml` says; an absent file says the defaults.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DaemonSettings {
    /// Where `serve` listens.
    #[serde(default)]
    pub listen: Listen,
    /// How the harness processes are treated.
    #[serde(default, skip_serializing_if = "Harnesses::is_empty")]
    pub harnesses: Harnesses,
    /// The terminals the daemon keeps.
    #[serde(default, skip_serializing_if = "Terminals::is_empty")]
    pub terminals: Terminals,
    /// The sign-in's issuer.
    #[serde(default, skip_serializing_if = "Account::is_empty")]
    pub account: Account,
    /// The relay linked to while signed in.
    #[serde(default, skip_serializing_if = "Relay::is_empty")]
    pub relay: Relay,
}

impl DaemonSettings {
    /// Reads `daemon.toml`.
    ///
    /// # Errors
    /// [`ConfigError::Toml`] for text that is not TOML or a key or value the file does not take.
    pub fn parse(text: &str) -> Result<Self, ConfigError> {
        Ok(toml::from_str(text)?)
    }

    /// The whole file written afresh: `[listen]` with its socket always said, then
    /// `[harnesses]`, `[terminals]`, `[account]` and `[relay]` when each says anything.
    ///
    /// # Errors
    /// [`ConfigError::Write`], which valid settings never give.
    pub fn print(&self) -> Result<String, ConfigError> {
        let listen = fields_of(
            &self.listen,
            &[
                "socket",
                "tcp",
                "allowed_origins",
                "allow",
                "insecure",
                "local",
                "door",
            ],
        )?;
        let mut tables = vec![(vec!["listen".to_owned()], listen)];
        if !self.harnesses.is_empty() {
            let harnesses = fields_of(&self.harnesses, &["idle_minutes", "adapters", "learn"])?;
            tables.push((vec!["harnesses".to_owned()], harnesses));
        }
        if !self.terminals.is_empty() {
            let order = ["open", "history_lines", "history_mib"];
            tables.push((
                vec!["terminals".to_owned()],
                fields_of(&self.terminals, &order)?,
            ));
        }
        if !self.account.is_empty() {
            let account = fields_of(&self.account, &["issuer"])?;
            tables.push((vec!["account".to_owned()], account));
        }
        if !self.relay.is_empty() {
            let relay = fields_of(&self.relay, &["url", "enabled", "admission"])?;
            tables.push((vec!["relay".to_owned()], relay));
        }
        Ok(fresh(&tables))
    }
}
