//! The daemon's two logs. Its own log: each core log line as one JSON object (`{at, level, event,
//! ...fields}`), at or above the level `LOCALIXD_LOG` names (`debug`, `info`, `warn`, the default,
//! or `off`), on stderr or, when `LOCALIXD_LOG_FILE` names one, in that file; stdout stays the
//! protocol's. And `access.log`, which a running `serve` keeps ([`Logger::with_access_log`],
//! [`crate::access_log`]). Both files are bounded (`localixd_fs::append`: moved aside once past 5
//! MB) and private (0600). A field named like a secret is written `[redacted]`, and a bearer token
//! or a token or a sign-in's code in a URL inside any text is cut out (S7, S8); what a terminal's
//! program writes is never a log line, so a sign-in's screen never reaches either log. A log that
//! cannot be written never stops anything. Each line written is also given, as written, to
//! whoever follows the log (`_ai.localix/daemon/logs/follow`, [`tap`]), while someone does.

use std::collections::BTreeMap;
use std::io::Write as _;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use localixd_contracts::time::Timestamp;
use localixd_core::{Level, Log};
use localixd_fs::append::{Appender, LOG_FILE_BYTES};

use crate::access_log::{ACCESS_LOG, AccessEvent};

pub mod tap;

use tap::Tap;

/// Writes log lines at or above a level, and access events when it keeps `access.log`; copied
/// into every task that logs. Its files live as long as the process (made once, at start).
#[derive(Debug, Clone, Copy)]
pub struct Logger {
    /// The least a line must matter to be written; none for `off`.
    most: Option<Level>,
    /// The log's file; none for stderr.
    file: Option<&'static Appender>,
    /// `access.log`, kept by `serve` alone.
    access: Option<&'static Appender>,
    /// Where each line written also goes while the log is followed (`serve`, `acp --embedded`).
    tap: Option<&'static Tap>,
}

/// A file made once for the life of the process, shared by every copy of the logger.
fn kept(path: PathBuf) -> &'static Appender {
    Box::leak(Box::new(Appender::new(path, LOG_FILE_BYTES)))
}

/// The wall clock now; none for a clock past the year 9999, when a line goes without it.
fn now() -> Option<Timestamp> {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| {
            u64::try_from(since.as_millis()).unwrap_or(u64::MAX)
        });
    Timestamp::from_unix_millis(millis)
}

impl Logger {
    /// A logger on stderr for the level `LOCALIXD_LOG` names: `debug`, `info`, `warn` (the
    /// default), `off`.
    #[must_use]
    pub fn from_env(level: Option<&str>) -> Self {
        let most = match level {
            Some("off") => None,
            Some("debug") => Some(Level::Debug),
            Some("info") => Some(Level::Info),
            Some(_) | None => Some(Level::Warn),
        };
        Self {
            most,
            file: None,
            access: None,
            tap: None,
        }
    }

    /// The daemon's logger from its environment: `LOCALIXD_LOG`'s level, in the file
    /// `LOCALIXD_LOG_FILE` names when it names one.
    #[must_use]
    pub fn from_settings(env: &BTreeMap<String, String>) -> Self {
        let file = env
            .get("LOCALIXD_LOG_FILE")
            .filter(|path| !path.is_empty())
            .map(|path| kept(PathBuf::from(path)));
        Self {
            file,
            ..Self::from_env(env.get("LOCALIXD_LOG").map(String::as_str))
        }
    }

    /// The same logger, keeping `access.log` in the daemon's folder `home` too.
    #[must_use]
    pub fn with_access_log(self, home: &std::path::Path) -> Self {
        Self {
            access: Some(kept(home.join(ACCESS_LOG))),
            ..self
        }
    }

    /// The same, its lines also given to whoever follows the log ([`Logger::tap`]), and the
    /// lines' other end for the shell to forward. Copies made before it are not followed.
    #[must_use]
    pub fn followable(self) -> (Self, tap::Following) {
        let (tap, following) = Tap::kept();
        let log = Self {
            tap: Some(tap),
            ..self
        };
        (log, following)
    }

    /// The file it writes to; none for stderr.
    #[must_use]
    pub fn file(&self) -> Option<&'static std::path::Path> {
        self.file.map(Appender::path)
    }

    /// The follow of its lines; none for a logger that is not [`Logger::followable`].
    #[must_use]
    pub const fn tap(&self) -> Option<&'static Tap> {
        self.tap
    }

    fn put(&self, line: &str) {
        match self.file {
            // A full disk or a folder gone: the line is lost, the daemon goes on.
            Some(file) => drop(file.append(line.as_bytes())),
            None => drop(std::io::stderr().write_all(line.as_bytes())),
        }
    }

    /// Writes one line, if its level is wanted.
    pub fn write(&self, log: &Log) {
        if self.most.is_none_or(|most| log.level > most) {
            return;
        }
        let mut line = serde_json::Map::new();
        if let Some(at) = now() {
            line.insert("at".into(), at.as_str().into());
        }
        line.insert("level".into(), level_name(log.level).into());
        line.insert("event".into(), log.event.into());
        for (key, value) in &log.fields {
            line.insert((*key).to_owned(), redact(key, value).into());
        }
        let mut text = serde_json::Value::Object(line).to_string();
        if let Some(tap) = self.tap {
            tap.put(&text);
        }
        text.push('\n');
        self.put(&text);
    }

    /// Appends an access event to `access.log`, when this logger keeps it.
    pub fn access(&self, event: &AccessEvent) {
        if let (Some(access), Some(at)) = (self.access, now()) {
            drop(access.append(event.line(&at).as_bytes()));
        }
    }
}

const fn level_name(level: Level) -> &'static str {
    match level {
        Level::Warn => "warn",
        Level::Info => "info",
        Level::Debug => "debug",
    }
}

/// Names whose values the log never writes.
const SECRET_NAMES: [&str; 16] = [
    "token",
    "authorization",
    "authorisation",
    "credential",
    "cookie",
    "ticket",
    "secret",
    "password",
    "apikey",
    "api_key",
    "usercode",
    "user_code",
    "devicecode",
    "device_code",
    "dpop",
    "psk",
];

/// A field's value as the log writes it: `[redacted]` for a name like a secret's, else the text
/// with every bearer credential and `token=`, `ticket=`, `key=` value cut out, and a sign-in's:
/// an OAuth callback's `code=` and `state=`, a device flow's `device_code=` and `user_code=`
/// (each ends in `code=`).
fn redact(name: &str, value: &str) -> String {
    let lower = name.to_ascii_lowercase();
    if SECRET_NAMES.iter().any(|secret| lower.contains(secret)) || lower.contains("api-key") {
        return "[redacted]".to_owned();
    }
    redact_text(value)
}

/// Whether a character ends a secret.
type Ends = fn(char) -> bool;

/// Where a secret starts after `at`, and the byte that ends it, if `text[at..]` begins one.
fn secret_at(text: &str, at: usize) -> Option<(usize, Ends)> {
    let rest = text.get(at..)?;
    for scheme in ["bearer", "dpop"] {
        let len = scheme.len();
        let matched = rest
            .get(..len)
            .is_some_and(|head| head.eq_ignore_ascii_case(scheme))
            && rest
                .as_bytes()
                .get(len)
                .is_some_and(|byte| matches!(byte, b' ' | b'\t'));
        if matched {
            let spaces = rest
                .get(len..)?
                .chars()
                .take_while(|ch| ch.is_whitespace())
                .map(char::len_utf8)
                .sum::<usize>();
            let ends: Ends = |ch| ch.is_whitespace() || "\"',;".contains(ch);
            return Some((at + len + spaces, ends));
        }
    }
    for query in [
        "token=",
        "ticket=",
        "key=",
        "code=",
        "state=",
        "secret=",
        "password=",
        "psk=",
    ] {
        let head = rest.get(..query.len()).map(str::to_ascii_lowercase);
        if head.as_deref() == Some(query) {
            let ends: Ends = |ch| ch.is_whitespace() || "&\"'".contains(ch);
            return Some((at + query.len(), ends));
        }
    }
    None
}

fn redact_text(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut at = 0;
    while let Some(ch) = text.get(at..).and_then(|rest| rest.chars().next()) {
        if let Some((start, ends)) = secret_at(text, at) {
            let len = text
                .get(start..)
                .unwrap_or_default()
                .chars()
                .take_while(|ch| !ends(*ch))
                .map(char::len_utf8)
                .sum::<usize>();
            if len > 0 {
                out.push_str(text.get(at..start).unwrap_or_default());
                out.push_str("[redacted]");
                at = start + len;
                continue;
            }
        }
        out.push(ch);
        at += ch.len_utf8();
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secrets_are_never_written() {
        assert_eq!(redact("linkToken", "lxd_abc"), "[redacted]");
        assert_eq!(redact("Authorization", "Bearer x"), "[redacted]");
        assert_eq!(redact("dpop", "eyJ..."), "[redacted]");
        assert_eq!(redact("psk", "abc123"), "[redacted]");
        assert_eq!(
            redact("error", "refused: Bearer abc.def, DPoP\tghi.jkl, then"),
            "refused: Bearer [redacted], DPoP\t[redacted], then"
        );
        assert_eq!(
            redact(
                "url",
                "wss://h/daemon/link?ticket=t1&secret=s1&password=p1&psk=k1&x=2 token=zz"
            ),
            "wss://h/daemon/link?ticket=[redacted]&secret=[redacted]&password=[redacted]&psk=[redacted]&x=2 token=[redacted]"
        );
        assert_eq!(redact("path", "/home/a/b"), "/home/a/b");
    }

    #[test]
    fn a_sign_in_code_is_never_written() {
        // Synthetic values: an OAuth callback, a device flow's codes, a code's own field.
        let callback = "http://127.0.0.1:61062/callback?code=SYNTH-oauth-1&state=SYNTH-state-2";
        let written = redact("url", callback);
        assert_eq!(
            written,
            "http://127.0.0.1:61062/callback?code=[redacted]&state=[redacted]"
        );
        let device = "device_code=SYNTH-dev-3 user_code=SYNTH-user-4 Code=SYNTH-5";
        let written = redact("error", device);
        for synthetic in ["SYNTH-dev-3", "SYNTH-user-4", "SYNTH-5"] {
            assert!(!written.contains(synthetic), "{written}");
        }
        for name in ["userCode", "user_code", "deviceCode", "device_code"] {
            assert_eq!(redact(name, "SYNTH-6"), "[redacted]", "{name}");
        }
        assert_eq!(redact("code", "0"), "0", "an exit code is no secret");
    }
}
