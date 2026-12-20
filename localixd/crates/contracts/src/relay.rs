//! The relay's protocol `localix-relay/1` as the daemon speaks it (`docs/link.md`): the relay's
//! address and the paths under it, the WebSocket subprotocol every connection asks, and the close
//! codes it ends one with. The relay carries a machine's streams for the devices of the same
//! Localix Account; it reads none of their frames.

use crate::ext::account::origin;
use crate::wire::text;

/// The Localix relay, which a daemon links to unless told otherwise.
pub const DEFAULT_RELAY: &str = "https://code.localix.ai/relay";

/// The WebSocket subprotocol of every connection to the relay (`Sec-WebSocket-Protocol`); a
/// relay that does not speak it answers 426.
pub const PROTOCOL: &str = "localix-relay.v2";

/// The most one frame of a relay stream holds: one record of the stream's channels
/// (`docs/channels.md`, "Records"), what the relay passes and no more.
pub const RECORD_BYTES: usize = 65_536;

/// The most streams a device is an end of at once at the relay, its own spare included (the
/// relay's `streams_per_device`, `server/docs/RELAY.md`, "Limits").
pub const STREAMS_PER_DEVICE: usize = 32;

/// The relay's close codes, each with the reason it sends.
pub mod close {
    /// The account's token was refused (`token`), or the last one taken ran out (`expired`):
    /// the device signs in again (`docs/link.md`, "The token").
    pub const TOKEN: u16 = 4401;
    /// The device's proof of its key was wrong, or did not come within 10 s (`proof`); or a
    /// connection to or from a device not in the account's trust log (`untrusted`).
    pub const PROOF: u16 = 4403;
    /// The machine asked for is not online. One outside the caller's trust log, another
    /// account's included, is [`PROOF`] (`untrusted`).
    pub const OFFLINE: u16 = 4404;
    /// A newer link of the same device replaced this one.
    pub const REPLACED: u16 = 4409;
    /// The device was removed from the account's trust log (`removed`): every socket of it.
    pub const REMOVED: u16 = 4410;
    /// Past the account's machines or the device's streams.
    pub const LIMITED: u16 = 4429;
    /// The relay restarts.
    pub const RESTARTING: u16 = 1012;
    /// The relay's store (the trust logs) is down: dialled again on the backoff.
    pub const STORE_DOWN: u16 = 1013;
    /// A text frame on a stream, which carries binary frames only.
    pub const TEXT: u16 = 1003;
    /// A frame larger than 32 MiB.
    pub const TOO_LARGE: u16 = 1008;
}

/// How a machine admits the account's devices, said in its hello (`docs/link.md`, "Admission",
/// `daemon.toml`'s `[relay] admission`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Admission {
    /// Every device signed in to the same account reaches the machine: the relay vouches for
    /// each end's account. The default.
    #[default]
    Account,
    /// Only the devices the account's trust log holds, each let in by a person's approval (six
    /// digits, `localixd devices approve`): what every machine before 0.11.0 did.
    Log,
}

impl Admission {
    /// Its word on the wire and in `daemon.toml`.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Account => "account",
            Self::Log => "log",
        }
    }
}

/// What a machine runs on, said in its hello: the account's list shows an icon and a hint by it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Platform {
    /// macOS.
    Macos,
    /// Linux.
    Linux,
    /// Windows.
    Windows,
    /// Android.
    Android,
}

impl Platform {
    /// The platform of the system named `os` (as Rust names it in its `OS` constant), if it is
    /// one the relay knows.
    #[must_use]
    pub fn of(os: &str) -> Option<Self> {
        match os {
            "macos" => Some(Self::Macos),
            "linux" => Some(Self::Linux),
            "windows" => Some(Self::Windows),
            "android" => Some(Self::Android),
            _ => None,
        }
    }

    /// Its word on the wire.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Macos => "macos",
            Self::Linux => "linux",
            Self::Windows => "windows",
            Self::Android => "android",
        }
    }
}

/// Whether `authority` (`host[:port]`) names this machine.
fn loopback(authority: &str) -> bool {
    let host = if let Some(bracketed) = authority.strip_prefix('[') {
        bracketed.split_once(']').map_or("", |(host, _)| host)
    } else {
        authority
            .split_once(':')
            .map_or(authority, |(host, _)| host)
    };
    matches!(host, "127.0.0.1" | "::1" | "localhost")
}

/// Whether `path` is a relay's path: empty, or `/` and segments of lower-case letters, digits,
/// `-`, `.`, `_` and `~`, none of them empty, `.` or `..`.
fn relay_path(path: &str) -> bool {
    path.is_empty()
        || path.strip_prefix('/').is_some_and(|segments| {
            segments.split('/').all(|segment| {
                !matches!(segment, "" | "." | "..")
                    && segment.bytes().all(|b| {
                        b.is_ascii_lowercase() || b.is_ascii_digit() || b"-._~".contains(&b)
                    })
            })
        })
}

/// `text` as a relay's address: an origin and a path under it (a last `/` allowed), `https://`
/// or `wss://` to any host, `http://` or `ws://` to this machine alone, all lower case.
fn relay(text: &str) -> Option<&str> {
    let kept = text.strip_suffix('/').unwrap_or(text);
    let (scheme, rest) = kept.split_once("://")?;
    let web = match scheme {
        "https" | "wss" => "https",
        "http" | "ws" => "http",
        _ => return None,
    };
    let (authority, path) = rest.find('/').map_or((rest, ""), |at| rest.split_at(at));
    let origin = origin(&format!("{web}://{authority}"))?;
    let whole = origin.split_once("://").map_or("", |(_, theirs)| theirs) == authority;
    (whole && relay_path(path) && kept.len() <= 255 && (web == "https" || loopback(authority)))
        .then_some(kept)
}

text!(
    /// The relay's address, `daemon.toml`'s `[relay] url`: an origin and a path under it,
    /// `https://` (or `wss://`) to any host, `http://` (or `ws://`) only to this machine
    /// (`127.0.0.1`, `[::1]`, `localhost`), so a token never crosses a network in the clear.
    RelayUrl,
    "a relay's address (https://, or http:// to this machine)",
    relay
);

impl Default for RelayUrl {
    fn default() -> Self {
        Self(DEFAULT_RELAY.to_owned())
    }
}

impl RelayUrl {
    /// The relay's address, `https://host[:port][/path]` (or `http://` to this machine), with no
    /// last `/`: what a device's proof is bound to and its access token is asked for
    /// (`resource`), and what its paths are under.
    #[must_use]
    pub fn address(&self) -> String {
        let (scheme, authority) = self.0.split_once("://").unwrap_or(("https", &self.0));
        let web = if matches!(scheme, "https" | "wss") {
            "https"
        } else {
            "http"
        };
        format!("{web}://{authority}")
    }

    fn socket(&self, path: &str) -> String {
        let address = self.address();
        let socket = address
            .replacen("https://", "wss://", 1)
            .replacen("http://", "ws://", 1);
        format!("{socket}{path}")
    }

    /// The machine's link, `wss://<relay>/v1/link`, the relay's path before `/v1`.
    #[must_use]
    pub fn link(&self) -> String {
        self.socket("/v1/link")
    }

    /// A stream the relay asked the machine for, or its spare (`spare`).
    #[must_use]
    pub fn stream(&self, id: &str) -> String {
        self.socket(&format!("/v1/stream/{id}"))
    }

    /// A relay client's connection to the machine `device`.
    #[must_use]
    pub fn connect(&self, device: &str) -> String {
        self.socket(&format!("/v1/connect/{device}"))
    }

    /// The account's machines online, `https://<relay>/v1/machines`.
    #[must_use]
    pub fn machines(&self) -> String {
        format!("{}/v1/machines", self.address())
    }

    /// This machine's row in the account's computers, `https://<relay>/v1/machines/self`: `PUT`
    /// says remote access was turned on or off, `DELETE` takes the row away at a sign-out.
    #[must_use]
    pub fn machine_self(&self) -> String {
        format!("{}/v1/machines/self", self.address())
    }

    /// The account's trust log's entries after the place `after`, `GET` (`docs/link.md`).
    #[must_use]
    pub fn log(&self, after: u64) -> String {
        format!("{}/v1/log?after={after}", self.address())
    }

    /// Where an entry of the account's trust log is posted, `https://<relay>/v1/log`.
    #[must_use]
    pub fn log_post(&self) -> String {
        format!("{}/v1/log", self.address())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn relay(text: &str) -> Option<RelayUrl> {
        RelayUrl::try_from(text.to_owned()).ok()
    }

    #[test]
    fn a_relay_is_an_address_in_the_clear_only_to_this_machine() {
        for fine in [
            "https://code.localix.ai/relay",
            "https://code.localix.ai/relay/",
            "https://code.localix.ai/relay",
            "https://code.localix.ai/relay/",
            "https://relay.example/a/b-c.d_e~f",
            "wss://relay.example:8443",
            "http://127.0.0.1:9",
            "ws://localhost:9",
            "http://[::1]:9",
        ] {
            assert!(relay(fine).is_some(), "{fine}");
        }
        for refused in [
            "http://relay.example",
            "ws://10.0.0.1",
            "https://relay.example//relay",
            "https://relay.example/relay//",
            "https://relay.example/./relay",
            "https://relay.example/../relay",
            "https://relay.example/Relay",
            "https://relay.example/re lay",
            "https://relay.example/relay?x",
            "https://relay.example/relay#x",
            "http://relay.example/relay",
            "https://a@relay.example",
            "https://relay.example?x",
            "https://Relay.example",
            "ftp://relay.example",
            "https://",
        ] {
            assert!(relay(refused).is_none(), "{refused}");
        }
    }

    #[test]
    fn its_paths_are_under_its_address() {
        let default = RelayUrl::default();
        assert_eq!(default.address(), "https://code.localix.ai/relay");
        assert_eq!(default.link(), "wss://code.localix.ai/relay/v1/link");
        assert_eq!(
            default.stream("spare"),
            "wss://code.localix.ai/relay/v1/stream/spare"
        );
        assert_eq!(
            default.machines(),
            "https://code.localix.ai/relay/v1/machines"
        );
        assert_eq!(
            default.log(7),
            "https://code.localix.ai/relay/v1/log?after=7"
        );
        assert_eq!(default.log_post(), "https://code.localix.ai/relay/v1/log");
        let local = relay("ws://127.0.0.1:9/").unwrap();
        assert_eq!(local.address(), "http://127.0.0.1:9");
        assert_eq!(local.connect("ab"), "ws://127.0.0.1:9/v1/connect/ab");
        let under = relay("wss://relay.example/a/b/").unwrap();
        assert_eq!(under.address(), "https://relay.example/a/b");
        assert_eq!(under.link(), "wss://relay.example/a/b/v1/link");
    }
}
