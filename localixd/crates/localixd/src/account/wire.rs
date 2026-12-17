//! What the keeper does outside itself, behind one seam: a request to the issuer, a loopback port
//! for the browser's answer, a write of `account.json` and a read of it once it changed on disk. `serve` and the commands use [`Net`]; the
//! simulation its own (V2). A request and a port run on tasks of their own and mail the keeper
//! what happens; a write is waited for, so writes are never reordered.

use std::future::Future;
use std::path::PathBuf;
use std::time::Duration;

use localixd_account::secrets::Secret;
use localixd_account::{HttpId, Input, Page, Request, Response, Seed, Stored};
use localixd_contracts::ext::account::AttemptId;
use localixd_http::Client;
use tokio::sync::{mpsc, oneshot};
use tokio::task::AbortHandle;

/// How long a request to the issuer may take, its answer read: past the 30 s the issuer holds a
/// device code's ask (RFC 8628 section 3.5), so a held answer is never cut off.
const DEADLINE: Duration = Duration::from_secs(45);

/// The most of an issuer's answer read: its key set is the largest, a few kilobytes.
const ANSWER_BYTES: u64 = 256 * 1024;

/// What a wire task mails the keeper.
#[derive(Debug)]
pub(super) enum Mail {
    /// An input as it is.
    Input(Input),
    /// A browser at the loopback port of `attempt`, waiting for its page.
    Callback {
        /// The attempt whose port it came to.
        attempt: AttemptId,
        /// Its query.
        params: Vec<(String, String)>,
        /// Where its page goes.
        page: oneshot::Sender<Page>,
    },
}

/// Where a wire task mails the keeper.
pub(super) type Back = mpsc::Sender<Mail>;

/// The keeper's way out.
pub(super) trait Wire: Send + 'static {
    /// The randomness of one attempt: the system's, or the simulation's own (V2).
    fn seed(&mut self) -> Result<Seed, String>;

    /// Sends `request` on a task of its own, which mails its answer as [`Input::Http`].
    fn http(&mut self, id: HttpId, request: Request, back: Back);

    /// Opens a loopback port for `attempt` on a task of its own, which mails
    /// [`Input::Listening`], then each browser at `/callback`; aborting it closes the port.
    fn listen(&mut self, attempt: AttemptId, back: Back) -> AbortHandle;

    /// Writes `account.json` private and whole, or removes it for `None`.
    fn save(&mut self, stored: Option<Stored>) -> impl Future<Output = Result<(), String>> + Send;

    /// Reads `account.json` as it is now: nothing when there is no file, or why it did not read.
    fn load(&mut self) -> impl Future<Output = Result<Option<Stored>, String>> + Send;
}

/// The wire `serve` and the commands use: the network through the `http` adapter, a port on
/// `127.0.0.1`, the file in the daemon's folder.
#[derive(Debug, Clone)]
pub(super) struct Net {
    client: Client,
    path: PathBuf,
}

impl Net {
    /// The wire that keeps the sign-in at `path`.
    pub(super) fn new(path: PathBuf) -> Self {
        Self {
            client: Client::new(DEADLINE),
            path,
        }
    }
}

impl Wire for Net {
    fn seed(&mut self) -> Result<Seed, String> {
        let mut seed = [0_u8; 32];
        localixd_e2e::random(&mut seed).map_err(|error| error.to_string())?;
        Ok(Seed(seed))
    }

    fn http(&mut self, id: HttpId, request: Request, back: Back) {
        let client = self.client.clone();
        tokio::spawn(async move {
            let (url, dpop) = (&request.url, request.dpop.as_ref().map(Secret::expose));
            let answer = match (&request.form, &request.access, dpop) {
                (Some(form), _, None) => (client.post_form(url, form.as_bytes(), ANSWER_BYTES))
                    .await
                    .map(|(status, body)| Response { status, body }),
                (Some(form), _, Some(proof)) => {
                    (client.post_form_proven(url, form.as_bytes(), proof, ANSWER_BYTES))
                        .await
                        .map(|(status, body)| Response { status, body })
                }
                (None, Some(token), Some(proof)) => {
                    (client.get_proven(url, token.expose(), proof, ANSWER_BYTES))
                        .await
                        .map(|(status, body)| Response { status, body })
                }
                // The machine sends an access token only with its proof; a `GET` without one
                // is a plain one (discovery, the keys, a picture).
                (None, _, _) => client
                    .get(&request.url, ANSWER_BYTES)
                    .await
                    .map(|body| Response { status: 200, body }),
            };
            let answer = answer.map_err(|error| error.to_string());
            drop(back.send(Mail::Input(Input::Http { id, answer })).await);
        });
    }

    fn listen(&mut self, attempt: AttemptId, back: Back) -> AbortHandle {
        tokio::spawn(super::callback::serve(attempt, back)).abort_handle()
    }

    fn save(&mut self, stored: Option<Stored>) -> impl Future<Output = Result<(), String>> + Send {
        let path = self.path.clone();
        async move {
            let written = tokio::task::spawn_blocking(move || write(&path, stored.as_ref())).await;
            written.map_err(|error| error.to_string())?
        }
    }

    fn load(&mut self) -> impl Future<Output = Result<Option<Stored>, String>> + Send {
        let path = self.path.clone();
        async move {
            let read = tokio::task::spawn_blocking(move || super::read(&path)).await;
            read.map_err(|error| error.to_string())?
        }
    }
}

/// Writes `stored` to `path` (0600, whole: a reader sees the old file or the new one), or
/// removes the file for `None`.
fn write(path: &std::path::Path, stored: Option<&Stored>) -> Result<(), String> {
    let said = |error: &dyn std::fmt::Display| format!("{}: {error}", path.display());
    match stored {
        Some(stored) => localixd_fs::builds::replace_private(path, &stored.to_bytes())
            .map_err(|error| said(&error)),
        None => match std::fs::remove_file(path) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(said(&error)),
            Ok(()) | Err(_) => Ok(()),
        },
    }
}
