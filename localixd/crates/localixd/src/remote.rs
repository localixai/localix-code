//! Remote access on this machine (`docs/link.md`, "Remote access"): a switch kept in
//! `remote.json` in the daemon's folder, off until the person turns it on. One task holds it while
//! `serve` runs (P2): the link is given the account's relay token only while it is on, so a
//! machine signed in with remote access off holds no link and everything local works. Turning it
//! off tells the relay first (`PUT /v1/machines/self {"remote":false}`), then the link closes;
//! turning it on tells the relay, then the link dials; a sign-out takes this machine's row away
//! (`DELETE /v1/machines/self`). A machine signed in with it off says so once as `serve` starts
//! and once when a sign-in is taken up, by the same call, so a row an older daemon left on reads
//! off; nothing dials for it, and a failure is logged, never retried on a period. What the switch
//! and the link stand at rides on the sign-in's
//! snapshot ([`RemoteNow`]). `localixd remote on|off` with no `serve` writes the file, and a
//! `serve` hears it change (its folder's watch) and follows it.

mod relay;

use std::path::{Path, PathBuf};

use localixd_account::secrets::Secret;
use localixd_contracts::ext::remote::LinkState;
use localixd_contracts::relay::RelayUrl;
use localixd_core::{AccountAnswer, Level, Log};
use tokio::sync::{mpsc, oneshot, watch};

use crate::account::Renewer;
use crate::log::Logger;

/// The file the switch is kept in, in the daemon's folder.
pub const REMOTE_FILE: &str = "remote.json";

/// How many asks wait for the task before their sender waits (S6).
const QUEUE: usize = 8;

/// What the switch and the link stand at now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RemoteNow {
    /// Whether remote access is on.
    pub on: bool,
    /// What the link is doing (offline while it is off).
    pub link: LinkState,
}

/// What the task is asked.
#[derive(Debug)]
enum Ask {
    /// Turn remote access on or off, and say how it went.
    Set(bool, oneshot::Sender<AccountAnswer>),
    /// The machine signs out: its row at the relay goes, then the answer.
    Forget(oneshot::Sender<()>),
    /// `remote.json` changed on disk: read it again and follow it.
    Changed,
}

/// A handle on the switch's task.
#[derive(Debug, Clone)]
pub struct RemoteHandle {
    asks: mpsc::Sender<Ask>,
    now: watch::Receiver<RemoteNow>,
}

impl RemoteHandle {
    /// Turns remote access on or off.
    pub async fn set(&self, on: bool) -> AccountAnswer {
        let (reply, answer) = oneshot::channel();
        if self.asks.send(Ask::Set(on, reply)).await.is_err() {
            return AccountAnswer::Failed(GONE.to_owned());
        }
        answer
            .await
            .unwrap_or_else(|_gone| AccountAnswer::Failed(GONE.to_owned()))
    }

    /// Takes this machine's row at the relay away before a sign-out; waits for the relay's
    /// answer (bounded), whatever it was.
    pub async fn forget(&self) {
        let (reply, done) = oneshot::channel();
        if self.asks.send(Ask::Forget(reply)).await.is_ok() {
            drop(done.await);
        }
    }

    /// Says `remote.json` changed on disk. A full queue already holds the same word: dropped.
    pub fn file_changed(&self) {
        drop(self.asks.try_send(Ask::Changed));
    }

    /// What the switch and the link stand at, told again at every change.
    #[must_use]
    pub fn now(&self) -> watch::Receiver<RemoteNow> {
        self.now.clone()
    }
}

/// What a call is told once the task is gone (the daemon ending).
const GONE: &str = "the remote access keeper has stopped";

/// What the switch's task runs on.
pub struct RemoteSetup {
    /// The daemon's folder.
    pub home: PathBuf,
    /// The log.
    pub log: Logger,
    /// The relay.
    pub relay: RelayUrl,
    /// The account's token for it, as it changes.
    pub token: watch::Receiver<Option<Secret>>,
    /// Where the relay's refusal of the token is said.
    pub renew: Renewer,
}

/// What [`start`] hands back: the handle, the token the link follows (the account's while remote
/// access is on, none while off), and where the link publishes what it is doing.
pub struct Started {
    /// The handle.
    pub handle: RemoteHandle,
    /// The link's token.
    pub gated: watch::Receiver<Option<Secret>>,
    /// Where the link says what it is doing.
    pub link: watch::Sender<LinkState>,
}

/// Starts the switch's task, from what `remote.json` holds now.
pub async fn start(setup: RemoteSetup) -> Started {
    let home = setup.home.clone();
    let on = match tokio::task::spawn_blocking(move || read(&home)).await {
        Ok(Ok(on)) => on,
        Ok(Err(why)) => unreadable(setup.log, &why),
        Err(error) => unreadable(setup.log, &error.to_string()),
    };
    let (asks, taken) = mpsc::channel(QUEUE);
    let (link_told, link) = watch::channel(LinkState::Offline);
    let account_token = setup.token.clone();
    let first = on.then(|| account_token.borrow().clone()).flatten();
    let (gate, gated) = watch::channel(first);
    let (now_told, now) = watch::channel(RemoteNow {
        on,
        link: LinkState::Offline,
    });
    let keeper = Keeper {
        on,
        signed_in: false,
        relay: relay::Teller::new(setup.relay, setup.renew, setup.log),
        home: setup.home,
        log: setup.log,
        token: account_token,
        link,
        gate,
        now: now_told,
    };
    tokio::spawn(keeper.run(taken));
    Started {
        handle: RemoteHandle { asks, now },
        gated,
        link: link_told,
    }
}

/// A file that did not read is off, said in the log.
fn unreadable(log: Logger, why: &str) -> bool {
    log.write(&Log::new(Level::Warn, "remote.unreadable").with("error", why));
    false
}

/// The task's own state.
struct Keeper {
    on: bool,
    /// Whether the account held a token when the keeper last looked: a sign-in taken up is the
    /// token coming after none.
    signed_in: bool,
    relay: relay::Teller,
    home: PathBuf,
    log: Logger,
    token: watch::Receiver<Option<Secret>>,
    link: watch::Receiver<LinkState>,
    gate: watch::Sender<Option<Secret>>,
    now: watch::Sender<RemoteNow>,
}

impl Keeper {
    async fn run(mut self, mut asks: mpsc::Receiver<Ask>) {
        self.signed_in_now().await;
        loop {
            tokio::select! {
                ask = asks.recv() => match ask {
                    Some(Ask::Set(on, reply)) => drop(reply.send(self.set(on, true).await)),
                    Some(Ask::Forget(reply)) => {
                        let token = self.token.borrow().clone();
                        self.relay.forget(token).await;
                        let _gone = reply.send(());
                    }
                    Some(Ask::Changed) => self.reread().await,
                    None => return,
                },
                changed = self.token.changed() => {
                    if changed.is_err() {
                        return;
                    }
                    self.signed_in_now().await;
                }
                changed = self.link.changed() => if changed.is_err() { return },
            }
            self.publish();
        }
    }

    /// Turns the switch to `on`, writing the file when `write` (a call; a change read from the
    /// file is already written). Off: the relay is told, then the link given no token. On: the
    /// relay is told, then the link given the token.
    async fn set(&mut self, on: bool, write: bool) -> AccountAnswer {
        if on == self.on {
            return AccountAnswer::Done;
        }
        if write {
            let home = self.home.clone();
            let written = tokio::task::spawn_blocking(move || save(&home, on)).await;
            let failed = match written {
                Ok(Ok(())) => None,
                Ok(Err(why)) => Some(why),
                Err(error) => Some(error.to_string()),
            };
            if let Some(why) = failed {
                return AccountAnswer::Failed(format!("{REMOTE_FILE} could not be written: {why}"));
            }
        }
        let token = self.token.borrow().clone();
        self.relay.remote(token, on).await;
        self.on = on;
        let state = if on { "on" } else { "off" };
        self.log
            .write(&Log::new(Level::Info, "remote.changed").with("remote", state));
        self.publish();
        AccountAnswer::Done
    }

    /// Tells the relay remote access is off when the machine is signed in now and was not when
    /// the keeper last looked (its start, or a sign-in taken up): a row an older daemon left on,
    /// or one a sign-in made, reads off at once. A renewed token is the same sign-in.
    async fn signed_in_now(&mut self) {
        let token = self.token.borrow_and_update().clone();
        let taken_up = token.is_some() && !self.signed_in;
        self.signed_in = token.is_some();
        if taken_up && !self.on {
            self.relay.remote(token, false).await;
        }
    }

    /// `remote.json` read again after it changed on disk, and followed.
    async fn reread(&mut self) {
        let home = self.home.clone();
        match tokio::task::spawn_blocking(move || read(&home)).await {
            Ok(Ok(on)) => drop(self.set(on, false).await),
            Ok(Err(why)) => drop(unreadable(self.log, &why)),
            Err(error) => drop(unreadable(self.log, &error.to_string())),
        }
    }

    /// The link's token and what the switch and the link stand at, each told when it changed.
    fn publish(&self) {
        let token = self.on.then(|| self.token.borrow().clone()).flatten();
        self.gate
            .send_if_modified(|told| std::mem::replace(told, token.clone()) != token);
        let link = if self.on {
            *self.link.borrow()
        } else {
            LinkState::Offline
        };
        let now = RemoteNow { on: self.on, link };
        self.now
            .send_if_modified(|told| std::mem::replace(told, now) != now);
    }
}

/// Whether `remote.json` in `home` says remote access is on: off when there is no file
/// (blocking: callers use `spawn_blocking` in a runtime).
///
/// # Errors
/// A file that cannot be read, or does not say `{"on": true|false}`.
pub fn read(home: &Path) -> Result<bool, String> {
    let path = home.join(REMOTE_FILE);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(error) => return Err(format!("{}: {error}", path.display())),
    };
    let value: serde_json::Value =
        serde_json::from_str(&text).map_err(|error| format!("{}: {error}", path.display()))?;
    value
        .get("on")
        .and_then(serde_json::Value::as_bool)
        .ok_or_else(|| format!("{}: no \"on\": true or false", path.display()))
}

/// Writes `remote.json` in `home` private and whole (S4; blocking).
///
/// # Errors
/// A file that cannot be written.
pub fn save(home: &Path, on: bool) -> Result<(), String> {
    let path = home.join(REMOTE_FILE);
    let text = format!("{{\"on\":{on}}}\n");
    localixd_fs::builds::replace_private(&path, text.as_bytes())
        .map_err(|error| format!("{}: {error}", path.display()))
}

#[cfg(test)]
mod tests;
