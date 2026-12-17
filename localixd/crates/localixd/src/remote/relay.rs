//! What the relay is told of this machine's row in the account's computers (`docs/link.md`,
//! "Remote access"): `PUT /v1/machines/self` when remote access is turned on or off, `DELETE` at
//! a sign-out, each with the account's relay token through the `http` adapter, bounded by one
//! deadline. Nothing here waits on the relay for the switch's sake: an answer that is not `204`
//! is logged with its typed cause, and a refused token is said to the account, which renews it.
//! A machine signed out tells nothing (it holds no token).

use std::time::Duration;

use localixd_account::secrets::Secret;
use localixd_contracts::relay::RelayUrl;
use localixd_core::{Level, Log};

use crate::account::Renewer;
use crate::log::Logger;

/// How long the relay may take to answer.
const WITHIN: Duration = Duration::from_secs(10);
/// The most of an answer read: the relay answers `204`, or a short error.
const ANSWER_MOST: u64 = 16 * 1024;

/// Why the relay was not told.
#[derive(Debug, thiserror::Error)]
pub(super) enum TellError {
    /// The request did not reach the relay, or its answer did not come in time.
    #[error("the relay could not be reached: {0}")]
    Unreached(#[source] localixd_http::HttpError),
    /// The relay refused the token (401): the account renews it.
    #[error("the relay refused the account's token (401)")]
    Token,
    /// The relay knows no row of this machine yet (404): its next link's hello makes one.
    #[error("the relay holds no row of this machine yet (404)")]
    NoRow,
    /// Any other answer.
    #[error("the relay answered {0}")]
    Status(u16),
}

/// Tells the relay of this machine's row.
#[derive(Debug, Clone)]
pub(super) struct Teller {
    relay: RelayUrl,
    http: localixd_http::Client,
    renew: Renewer,
    log: Logger,
}

impl Teller {
    pub(super) fn new(relay: RelayUrl, renew: Renewer, log: Logger) -> Self {
        Self {
            relay,
            http: localixd_http::Client::new(WITHIN),
            renew,
            log,
        }
    }

    /// Says remote access was turned `on` or off; nothing while signed out.
    pub(super) async fn remote(&self, token: Option<Secret>, on: bool) {
        let Some(token) = token else { return };
        let body = format!("{{\"remote\":{on}}}");
        let url = self.relay.machine_self();
        let answered = (self.http)
            .put_json_bearer(&url, token.expose(), body.as_bytes(), ANSWER_MOST)
            .await;
        match self.read(answered, &token) {
            // No row yet: the hello of the link that dials next makes one.
            Ok(()) | Err(TellError::NoRow) => {}
            Err(error) => self.said("remote.untold", &error),
        }
    }

    /// Takes this machine's row away at a sign-out; nothing while signed out.
    pub(super) async fn forget(&self, token: Option<Secret>) {
        let Some(token) = token else { return };
        let url = self.relay.machine_self();
        let answered = (self.http)
            .delete_bearer(&url, token.expose(), ANSWER_MOST)
            .await;
        if let Err(error) = self.read(answered, &token) {
            self.said("remote.unforgotten", &error);
        }
    }

    fn read(
        &self,
        answered: Result<(u16, Vec<u8>), localixd_http::HttpError>,
        token: &Secret,
    ) -> Result<(), TellError> {
        let (status, _body) = answered.map_err(TellError::Unreached)?;
        match status {
            200..=299 => Ok(()),
            401 => {
                self.renew.refused(token.expose());
                Err(TellError::Token)
            }
            404 => Err(TellError::NoRow),
            status => Err(TellError::Status(status)),
        }
    }

    fn said(&self, event: &'static str, error: &TellError) {
        let line = Log::new(Level::Warn, event).with("error", error.to_string());
        self.log.write(&line);
    }
}
