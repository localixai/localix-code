//! The relay's text frames, `localix-relay/1` (`docs/link.md`), read and written here alone: the
//! challenge a connection is admitted by and the device's proof, the machine's hello, what the
//! relay says on the link (a stream to open, a restart, throttling), and its list of the
//! account's machines. What is read comes from outside, so each reader takes any text and answers
//! `None` (or a refusal) for one that is not what it should be; none panics (V5).

use localixd_contracts::relay::{Admission, Platform};
use localixd_contracts::time::Timestamp;
use localixd_contracts::wire::base64::{decode_url, encode_url};
use serde_json::{Value, json};

/// The most a hello may be, in bytes: the relay refuses a larger one.
pub const HELLO_MOST: usize = 8 * 1024;

/// The most characters of a name or a host name a hello carries, the most the relay takes; longer
/// ones are cut.
const NAME_MOST: usize = 255;

/// The most characters of a version a hello carries.
const VERSION_MOST: usize = 64;

/// The challenge in the relay's first frame, `{"challenge":"<base64url of 32 bytes>"}`.
#[must_use]
pub fn challenge(text: &str) -> Option<[u8; 32]> {
    let value: Value = serde_json::from_str(text).ok()?;
    let bytes = decode_url(value.get("challenge")?.as_str()?).ok()?;
    bytes.try_into().ok()
}

/// The device's answer to a challenge: its Ed25519 public key and the signature.
#[must_use]
pub fn proof(key: &[u8; 32], signature: &[u8; 64]) -> String {
    json!({ "proof": { "key": encode_url(key), "sig": encode_url(signature) } }).to_string()
}

/// What a machine says of itself on its link, which the relay lists to the account's devices.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Hello {
    /// Its name, as a person would say it.
    pub name: String,
    /// Its network host name.
    pub hostname: String,
    /// The daemon's version.
    pub version: String,
    /// Its Noise static key (X25519), which a client pins when it pairs.
    pub noise: [u8; 32],
    /// How it admits the account's devices (`docs/link.md`, "Admission").
    pub admission: Admission,
    /// What it runs on, when it is a system the relay knows.
    pub platform: Option<Platform>,
}

fn cut(text: &str, most: usize) -> String {
    text.chars().take(most).collect()
}

/// The hello's frame, `{"hello":{"name","hostname","version","noise","admission","platform"?}}`,
/// each text cut so the frame is within [`HELLO_MOST`] whatever it was given.
#[must_use]
pub fn hello(hello: &Hello) -> String {
    let mut said = json!({
        "name": cut(&hello.name, NAME_MOST),
        "hostname": cut(&hello.hostname, NAME_MOST),
        "version": cut(&hello.version, VERSION_MOST),
        "noise": encode_url(&hello.noise),
        "admission": hello.admission.as_str(),
    });
    if let (Some(platform), Some(fields)) = (hello.platform, said.as_object_mut()) {
        fields.insert("platform".to_owned(), Value::from(platform.as_str()));
    }
    json!({ "hello": said }).to_string()
}

/// What the relay said on the link.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Said {
    /// `{"open":"<id>"}`: a client opened a stream to this machine.
    Open(String),
    /// `{"restarting":{"inMs":N}}`: the relay restarts; dial again after `in_ms`.
    Restarting {
        /// When to dial again, the relay's spread for this machine.
        in_ms: u64,
    },
    /// `{"throttled":{"retryAfterMs":N}}`: this device's bytes are held back a while.
    Throttled {
        /// For about how long.
        retry_after_ms: u64,
    },
    /// Anything else: heard, and nothing to do.
    Other,
}

/// What the relay's text frame on the link says.
#[must_use]
pub fn said(text: &str) -> Said {
    let Ok(value) = serde_json::from_str::<Value>(text) else {
        return Said::Other;
    };
    if let Some(id) = value.get("open").and_then(Value::as_str) {
        return Said::Open(id.to_owned());
    }
    let number = |key: &str, field: &str| value.get(key)?.get(field)?.as_u64();
    if let Some(in_ms) = number("restarting", "inMs") {
        return Said::Restarting { in_ms };
    }
    if let Some(retry_after_ms) = number("throttled", "retryAfterMs") {
        return Said::Throttled { retry_after_ms };
    }
    Said::Other
}

/// Whose a stream the relay brought is, by the relay's word before its first frame (`docs/link.md`,
/// "Whose a stream is"). Only [`Client::Member`] lets an unknown key in by account; the default
/// is the stream that said nothing, which never does.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Client {
    /// No word, or one that is not the relay's: a relay from before the word, or a stream that
    /// did not come through the relay at all. Let in as before admission by account.
    #[default]
    Unmarked,
    /// `{"client":"guest"}`: a client with no token of this account (`/v1/pair`, `/v1/reach`).
    Guest,
    /// `{"client":"member"}`: a client the relay admitted by a token of this machine's account.
    Member,
}

/// Whose the stream is, by the relay's word (`None` when its first frame came with no word):
/// exactly `{"client":"member"}` or `{"client":"guest"}`; anything else is [`Client::Unmarked`].
#[must_use]
pub fn client(word: Option<&str>) -> Client {
    let Some(Ok(Value::Object(fields))) = word.map(serde_json::from_str::<Value>) else {
        return Client::Unmarked;
    };
    match (fields.len(), fields.get("client").and_then(Value::as_str)) {
        (1, Some("member")) => Client::Member,
        (1, Some("guest")) => Client::Guest,
        _ => Client::Unmarked,
    }
}

/// One machine of the account the relay lists, `GET /v1/machines`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Listed {
    /// Its device id (32 lower-case hex characters, as the relay derives it from its key).
    pub device: String,
    /// Its name.
    pub name: String,
    /// Its host name.
    pub hostname: String,
    /// Its daemon's version.
    pub version: String,
    /// Its Noise static key.
    pub noise: [u8; 32],
    /// Since when it is linked: the relay's unix seconds as a timestamp, or its text.
    pub since: Option<String>,
}

fn listed(value: &Value) -> Option<Listed> {
    let text = |key: &str| value.get(key)?.as_str().map(str::to_owned);
    let device = text("device")?;
    let hex = |byte: u8| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte);
    if device.len() != 32 || !device.bytes().all(hex) {
        return None;
    }
    let noise = decode_url(value.get("noise")?.as_str()?)
        .ok()?
        .try_into()
        .ok()?;
    Some(Listed {
        device,
        name: cut(&text("name")?, NAME_MOST),
        hostname: cut(&text("hostname")?, NAME_MOST),
        version: cut(&text("version")?, VERSION_MOST),
        noise,
        since: text("since").or_else(|| since(value.get("since")?.as_u64()?)),
    })
}

/// The relay's `since`, unix seconds, as the contract's timestamp text.
fn since(seconds: u64) -> Option<String> {
    let at = Timestamp::from_unix_millis(seconds.checked_mul(1000)?)?;
    Some(at.as_str().to_owned())
}

/// The relay's list of the account's machines: a JSON array of machines. An entry that is not
/// one is refused with the whole answer, so a list is never shown in part.
///
/// # Errors
/// In words, for a body that is not such a list.
pub fn machines(body: &[u8]) -> Result<Vec<Listed>, String> {
    let value: Value =
        serde_json::from_slice(body).map_err(|error| format!("not JSON: {error}"))?;
    let entries = value.as_array().ok_or("not a list of machines")?;
    entries
        .iter()
        .map(|entry| {
            listed(entry).ok_or_else(|| format!("not a machine: {}", cut(&entry.to_string(), 120)))
        })
        .collect()
}

#[cfg(test)]
mod tests;
