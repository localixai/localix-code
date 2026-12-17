//! The switch at a machine's first start with this version (`docs/link.md`, "Remote access"):
//! with no `remote.json` yet, a machine that was reachable before (signed in, and an earlier
//! `serve` kept its link's record) starts with remote access on, so an upgrade that comes before
//! the app with the switch leaves no computer out of reach; any other starts off, so a fresh
//! install, which signs in after its first start, is off until the person turns it on. The word
//! is written then, and said once in the log; every later start reads the file.

use std::path::Path;

use localixd_core::{Level, Log};

use super::{REMOTE_FILE, save};
use crate::log::Logger;

/// What `remote.json` in `home` says, or the first start's word written now when there is none
/// (blocking: callers use `spawn_blocking`).
///
/// # Errors
/// A file that cannot be read, does not say `{"on": true|false}`, or cannot be written.
pub(super) fn kept_or_first(home: &Path, log: Logger) -> Result<bool, String> {
    if let Some(on) = kept(home)? {
        return Ok(on);
    }
    let reachable =
        crate::account::holds_sign_in(home) && home.join(crate::link::files::LINK_STATUS).exists();
    save(home, reachable)?;
    let said = if reachable { "on" } else { "off" };
    let why = if reachable {
        "signed in and linked before"
    } else {
        "a first start"
    };
    let line = Log::new(Level::Info, "remote.first_start").with("remote", said);
    log.write(&line.with("why", why));
    Ok(reachable)
}

/// What `remote.json` in `home` says; none when there is no file.
///
/// # Errors
/// A file that cannot be read, or does not say `{"on": true|false}`.
pub(super) fn kept(home: &Path) -> Result<Option<bool>, String> {
    let path = home.join(REMOTE_FILE);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("{}: {error}", path.display())),
    };
    let value: serde_json::Value =
        serde_json::from_str(&text).map_err(|error| format!("{}: {error}", path.display()))?;
    value
        .get("on")
        .and_then(serde_json::Value::as_bool)
        .map(Some)
        .ok_or_else(|| format!("{}: no \"on\": true or false", path.display()))
}
