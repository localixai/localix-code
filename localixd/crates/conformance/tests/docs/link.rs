//! The examples that are not ACP: what the relay's frames and its list of machines carry, each
//! read by the code that reads it on the daemon (`localixd-link`'s `frames`, the contract's
//! `PairingHello`, `localixd-trust`'s readers of the trust log) or, where only the relay reads it,
//! held to what the daemon writes; and the configuration files, read by `localixd-config` as the
//! daemon reads them.

use localixd_config::access::AccessConfig;
use localixd_config::daemon::DaemonSettings;
use localixd_config::harnesses::UserConfig;
use localixd_contracts::link_e2e::PairingHello;
use localixd_contracts::relay::{Admission, Platform};
use localixd_contracts::wire::base64::decode_url;
use localixd_link::StreamId;
use localixd_link::frames::{self, Hello, Said};
use localixd_trust::{Entry, frames as trust_frames, relay};
use serde_json::{Map, Value};

fn object(body: &str) -> Result<Map<String, Value>, String> {
    match serde_json::from_str(body) {
        Ok(Value::Object(fields)) => Ok(fields),
        Ok(other) => Err(format!("not an object: {other}")),
        Err(error) => Err(format!("not JSON: {error}")),
    }
}

fn text<'a>(fields: &'a Map<String, Value>, name: &str) -> Result<&'a str, String> {
    fields
        .get(name)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("{name} is not a string"))
}

/// Exactly these keys, in this order.
fn keys(fields: &Map<String, Value>, names: &[&str]) -> Result<(), String> {
    let had: Vec<&str> = fields.keys().map(String::as_str).collect();
    if had == names {
        Ok(())
    } else {
        Err(format!("keys {had:?}, not {names:?}"))
    }
}

/// The one object under `name`, as the frame `{"<name>": {...}}` holds it.
fn inner(body: &str, name: &str) -> Result<Map<String, Value>, String> {
    let fields = object(body)?;
    keys(&fields, &[name])?;
    fields[name]
        .as_object()
        .cloned()
        .ok_or_else(|| format!("{name} is not an object: {}", fields[name]))
}

/// `fields[name]` as base64url of exactly `bytes` bytes.
fn bytes(fields: &Map<String, Value>, name: &str, bytes: usize) -> Result<Vec<u8>, String> {
    let decoded = decode_url(text(fields, name)?).map_err(|error| format!("{name}: {error}"))?;
    if decoded.len() == bytes {
        Ok(decoded)
    } else {
        Err(format!("{name} is {} bytes, not {bytes}", decoded.len()))
    }
}

/// A proof as the relay reads it: a key of 32 bytes and a signature of 64.
fn proof(body: &str) -> Result<(), String> {
    let fields = inner(body, "proof")?;
    keys(&fields, &["key", "sig"])?;
    bytes(&fields, "key", 32).and_then(|_| bytes(&fields, "sig", 64).map(drop))
}

/// A hello exactly as the daemon writes one of its facts.
fn hello(body: &str) -> Result<(), String> {
    let fields = inner(body, "hello")?;
    let base = ["name", "hostname", "version", "noise", "admission"];
    keys(&fields, &base).or_else(|_| keys(&fields, &[&base[..], &["platform"]].concat()))?;
    let noise: [u8; 32] = bytes(&fields, "noise", 32)?
        .try_into()
        .map_err(|_short| "noise".to_owned())?;
    let admission = match text(&fields, "admission")? {
        "account" => Admission::Account,
        "log" => Admission::Log,
        other => return Err(format!("admission {other}")),
    };
    let platform = match fields.get("platform") {
        Some(_) => {
            let named = text(&fields, "platform")?;
            Some(Platform::of(named).ok_or_else(|| format!("platform {named}"))?)
        }
        None => None,
    };
    let written = frames::hello(&Hello {
        name: text(&fields, "name")?.to_owned(),
        hostname: text(&fields, "hostname")?.to_owned(),
        version: text(&fields, "version")?.to_owned(),
        noise,
        admission,
        platform,
    });
    let (written, given): (Value, Value) = (
        serde_json::from_str(&written).map_err(|error| error.to_string())?,
        serde_json::from_str(body).map_err(|error| error.to_string())?,
    );
    if written == given {
        Ok(())
    } else {
        Err(format!("the daemon writes {written}"))
    }
}

/// What the relay says on the link, as the daemon reads it: `shape` names what it must be.
fn said(shape: &str, body: &str) -> Result<(), String> {
    match (shape, frames::said(body)) {
        ("open", Said::Open(id)) => StreamId::parse(&id)
            .map(drop)
            .map_err(|error| format!("{id}: {error}")),
        ("restarting", Said::Restarting { .. }) | ("throttled", Said::Throttled { .. }) => Ok(()),
        (_, other) => Err(format!("read as {other:?}")),
    }
}

fn ticket(fields: &Map<String, Value>) -> Result<(), String> {
    keys(fields, &["ticket", "expires_in"])?;
    let ticket = text(fields, "ticket")?;
    let seconds = fields["expires_in"].as_u64().filter(|seconds| *seconds > 0);
    if ticket.is_empty() || seconds.is_none() {
        return Err("a ticket and its seconds".to_owned());
    }
    Ok(())
}

/// A page's ask for a ticket (`docs/link.md`, "A browser"): `connect` with a machine's device
/// id, or `enroll` alone.
fn ticket_ask(fields: &Map<String, Value>) -> Result<(), String> {
    match text(fields, "purpose")? {
        "enroll" => keys(fields, &["purpose"]),
        "connect" => {
            keys(fields, &["purpose", "device"])?;
            let device = text(fields, "device")?;
            let hex = device.len() == 32
                && device
                    .bytes()
                    .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'));
            hex.then_some(())
                .ok_or_else(|| format!("{device:?} is no device id"))
        }
        other => Err(format!("{other:?} is no purpose")),
    }
}

/// The trust log's shapes (`docs/link.md`, "The trust log"), each read by the trust crate's
/// reader of it: a page, an answer to an entry, a refusal, the link's frames about the log and an
/// enrolment's step; the two that only the relay reads held to what the daemon writes.
fn trust(shape: &str, body: &str) -> Result<(), String> {
    let read = |taken: bool| taken.then_some(()).ok_or_else(|| format!("not a {shape}"));
    match shape {
        "log-page" => read(relay::read_page(body.as_bytes()).is_some()),
        "log-tip" => read(relay::read_tip(body.as_bytes()).is_some()),
        "log-refused" => read(relay::read_error(body.as_bytes()).is_some()),
        "log" => read(relay::read_log_frame(body).is_some()),
        "enroll" => read(trust_frames::read(body).is_some()),
        "log-entry" => {
            let fields = object(body)?;
            keys(&fields, &["entry"])?;
            let bytes = decode_url(text(&fields, "entry")?).map_err(|error| error.to_string())?;
            Entry::parse(&bytes)
                .map(drop)
                .map_err(|error| error.to_string())
        }
        "auth" => object(body).and_then(|fields| {
            keys(&fields, &["auth"])?;
            text(&fields, "auth").map(drop)
        }),
        "auth-ok" => {
            let fields = inner(body, "authOk")?;
            keys(&fields, &["exp"])?;
            read(fields["exp"].is_u64())
        }
        _ => Err(format!("no link shape {shape}")),
    }
}

/// A nameplate as the machine says it: 32 lower-case hex characters.
fn nameplate(text: &str) -> Result<(), String> {
    let hex = text.len() == 32
        && text
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'));
    hex.then_some(())
        .ok_or_else(|| format!("{text:?} is not a nameplate (32 lower-case hex)"))
}

/// What the machine says on the link of the invites it holds (`pairing`, `paired`).
fn pairing(shape: &str, body: &str) -> Result<(), String> {
    let fields = object(body)?;
    keys(&fields, &[shape])?;
    if shape == "paired" {
        return nameplate(text(&fields, "paired")?);
    }
    let said = inner(body, "pairing")?;
    keys(&said, &["expiresInMs", "nameplate"])?;
    said["expiresInMs"]
        .as_u64()
        .ok_or_else(|| "expiresInMs is not a count of milliseconds".to_owned())?;
    nameplate(text(&said, "nameplate")?)
}

/// What is wrong with a `json link <shape>` block.
pub(crate) fn check(shape: &str, body: &str) -> Vec<String> {
    let checked = match shape {
        "challenge" => frames::challenge(body)
            .map(drop)
            .ok_or_else(|| "not a challenge of 32 bytes".to_owned()),
        "proof" => proof(body),
        "hello" => hello(body),
        "open" | "restarting" | "throttled" => said(shape, body),
        "machines" => frames::machines(body.as_bytes()).map(drop),
        "pairing-hello" => serde_json::from_str::<PairingHello>(body)
            .map(drop)
            .map_err(|error| error.to_string()),
        "pairing" | "paired" => pairing(shape, body),
        "ticket" => object(body).and_then(|fields| ticket(&fields)),
        "ticket-ask" => object(body).and_then(|fields| ticket_ask(&fields)),
        _ => trust(shape, body),
    };
    checked.err().into_iter().collect()
}

/// What is wrong with a `toml <file>` block, read as the daemon reads that file.
pub(crate) fn config(file: &str, body: &str) -> Vec<String> {
    let read = match file {
        "harnesses" => UserConfig::parse(body).map(drop),
        "daemon" => DaemonSettings::parse(body).map(drop),
        "access" => AccessConfig::parse(body).map(drop),
        _ => return vec![format!("no configuration file {file:?}")],
    };
    read.err()
        .map(|error| format!("{file}.toml: {error}"))
        .into_iter()
        .collect()
}
