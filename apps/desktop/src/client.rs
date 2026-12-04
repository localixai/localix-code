//! The client's side of the socket: reach the app that runs, say `initialize`, and keep a
//! [`Link`] to ask on. Nothing here starts the app: only the person opens it, and every other
//! party only connects to it. Its clients are the app itself (one opened while another runs asks
//! that one for its window) and the tests.

mod link;
mod params;

use std::os::unix::net::UnixStream;
use std::time::Duration;

use std::sync::Arc;

use serde_json::{Value, json};

pub use link::{Answer, Error, Link, Notes};
pub use params::{Caller, environment};

use crate::wire::PROTOCOL;

/// How long the handshake may take.
const SHAKE: Duration = Duration::from_secs(10);

/// What the app said of itself.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Server {
    pub version: String,
    pub build: String,
    pub pid: u64,
}

/// A connection with its handshake done.
pub struct Client {
    pub link: Link,
    pub server: Server,
}

impl Client {
    /// The app that runs, or `None` when nothing listens. `notes` hears the app's
    /// notifications.
    pub fn connect(notes: &Notes) -> Result<Option<Self>, String> {
        match UnixStream::connect(crate::paths::socket()) {
            Ok(stream) => Self::over(stream, notes).map(Some),
            Err(_) => Ok(None),
        }
    }
    /// The handshake over `stream`.
    pub fn over(stream: UnixStream, notes: &Notes) -> Result<Self, String> {
        // Before anything is sent (the caller's environment goes with a call): whatever
        // listens at the socket's path must be this user's own app.
        if !crate::wire::peer::is_own(&stream) {
            return Err("the socket is another user's: this is not your Localix Code".into());
        }
        let link = Link::open(stream, Notes::clone(notes))
            .map_err(|e| format!("the server's socket: {e}"))?;
        let hello = json!({
            "protocolVersion": PROTOCOL,
            "clientInfo": {"name": "localix-code", "version": env!("CARGO_PKG_VERSION"), "build": crate::server::build()},
            "capabilities": {"binary": true},
        });
        let answer = link
            .request("initialize", hello, Some(SHAKE))
            .map_err(|why| match why {
                Error::Foreign(detail) => format!(
                    "another build's server answers, of another protocol: quit Localix Code and call again ({detail})"
                ),
                Error::Broken(_) | Error::Timeout => {
                    format!("the server did not complete the handshake: {why}")
                }
                Error::Rpc(error) => error.message,
            })?;
        let info = &answer.value["serverInfo"];
        let text = |name: &str| info[name].as_str().unwrap_or_default().to_string();
        let server = Server {
            version: text("version"),
            build: text("build"),
            pid: info["pid"].as_u64().unwrap_or(0),
        };
        Ok(Self { link, server })
    }

    /// `method` asked, waiting for the answer.
    pub fn request(&self, method: &str, params: Value) -> Result<Answer, Error> {
        self.link.request(method, params, None)
    }
}

/// Why a call has no answer.
pub enum Trouble {
    /// The app does not run.
    None,
    /// The server spoke, and said no.
    Refused(String),
    /// The server could not be reached.
    Lost(String),
}

/// `method` asked of the app that runs, once more after a connection that broke under it.
pub fn ask(method: &str, params: &Value) -> Result<Answer, Trouble> {
    let notes: Notes = Arc::new(|_, _| {});
    // Every request has a key, so that the one made again is not done twice.
    let mut params = params.clone();
    if let Some(fields) = params.as_object_mut() {
        fields
            .entry("idempotencyKey")
            .or_insert_with(|| json!(crate::token()));
    }
    let mut last = Trouble::None;
    let mut asked = false;
    for _ in 0..2 {
        let client = match Client::connect(&notes) {
            Ok(Some(client)) => client,
            Ok(None) if asked => {
                return Err(Trouble::Lost(
                    "Localix Code went away while this call ran".into(),
                ));
            }
            Ok(None) => return Err(Trouble::None),
            Err(why) => return Err(Trouble::Lost(why)),
        };
        match client.request(method, params.clone()) {
            Ok(answer) => return Ok(answer),
            Err(Error::Rpc(error)) => return Err(Trouble::Refused(error.message)),
            Err(other @ (Error::Broken(_) | Error::Timeout | Error::Foreign(_))) => {
                last = Trouble::Lost(other.to_string());
                // The app took the call, then the connection broke: an app still there answers
                // the retry from what it kept, and one that is gone was quit.
                asked = true;
            }
        }
    }
    Err(last)
}

#[cfg(test)]
#[path = "client_tests.rs"]
mod tests;
