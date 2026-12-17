//! The simulation's world: the fake issuer of `localixd-conformance`, asked in process at the
//! paused clock's moment, holding a device code's pending ask until the person answers or the
//! hold ends, as the Localix Account server does; loopback ports that are entries in a table;
//! `account.json` as a list of writes; seeds counted up. A browser is the test's, sent where the
//! issuer redirects it.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use localixd_account::{HttpId, Input, Page, Request, Response, Seed, Stored};
use localixd_conformance::issuer::Issuer;
use localixd_contracts::ext::account::AttemptId;
use tokio::sync::{Mutex, Notify, oneshot};
use tokio::task::AbortHandle;
use tokio::time::Instant;

use super::super::wire::{Back, Mail, Wire};

/// The issuer's address.
pub(super) const ISSUER: &str = "https://account.test";
/// The wall clock at the start of every run: 2026-12-01T00:00:00Z.
pub(super) const WALL_MS: u64 = 1_795_996_800_000;
/// How long the fake holds a device code's pending ask (the server's 30 s).
pub(super) const HOLD: Duration = Duration::from_secs(30);

/// What the world holds; the keeper's wire and the test share it.
pub(super) struct State {
    pub(super) issuer: Issuer,
    /// Every write of `account.json`, in order: `None` for a removal.
    pub(super) saved: Vec<Option<Stored>>,
    /// Whether the next writes fail, as on a full disk.
    pub(super) disk_full: bool,
    /// The open ports: each attempt's, and how to reach its keeper.
    ports: BTreeMap<u16, (AttemptId, Back, AbortHandle)>,
    next: u64,
    started: Instant,
}

impl State {
    /// When the run began.
    pub(super) const fn started(&self) -> Instant {
        self.started
    }
}

/// The world, shared.
#[derive(Clone)]
pub(super) struct World {
    pub(super) state: Arc<Mutex<State>>,
    /// Told when the person answers a device code, so a held ask is answered at once.
    answered: Arc<Notify>,
}

impl World {
    pub(super) fn new() -> Self {
        let state = State {
            issuer: Issuer::new(ISSUER),
            saved: Vec::new(),
            disk_full: false,
            ports: BTreeMap::new(),
            next: 0,
            started: Instant::now(),
        };
        Self {
            state: Arc::new(Mutex::new(state)),
            answered: Arc::new(Notify::new()),
        }
    }

    /// The person approves the device code `user_code`; a held ask is answered at once.
    pub(super) async fn approve(&self, user_code: &str) {
        self.state.lock().await.issuer.approve(user_code);
        self.answered.notify_waiters();
    }

    /// What the issuer was asked, in order.
    pub(super) async fn asked(&self) -> Vec<String> {
        self.state.lock().await.issuer.asked().to_vec()
    }

    /// The ports open now.
    pub(super) async fn open_ports(&self) -> usize {
        let state = self.state.lock().await;
        let open = state.ports.values();
        open.filter(|(_, _, port)| !port.is_finished()).count()
    }

    /// A browser that opened `authorize`: sent back to the loopback port the issuer redirects
    /// to, the page it is shown there; `None` when nothing listens there.
    pub(super) async fn browse(&self, authorize: &str) -> Option<Page> {
        let redirect = self.state.lock().await.issuer.browser(authorize)?;
        self.callback(&redirect).await
    }

    /// A browser at `redirect` (`http://127.0.0.1:<port>/callback?…`): the page it is shown.
    pub(super) async fn callback(&self, redirect: &str) -> Option<Page> {
        let rest = redirect.strip_prefix("http://127.0.0.1:")?;
        let (port, query) = rest.split_once("/callback?")?;
        let port: u16 = port.parse().ok()?;
        let (attempt, back) = {
            let state = self.state.lock().await;
            let (attempt, back, open) = state.ports.get(&port)?;
            if open.is_finished() {
                return None;
            }
            (attempt.clone(), back.clone())
        };
        let params = query
            .split('&')
            .filter_map(|pair| pair.split_once('='))
            .map(|(name, value)| (name.to_owned(), unescape(value)))
            .collect();
        let (page, shown) = oneshot::channel();
        let mail = Mail::Callback {
            attempt,
            params,
            page,
        };
        back.send(mail).await.ok()?;
        shown.await.ok()
    }
}

/// `%XX` decoded.
fn unescape(text: &str) -> String {
    let mut out = Vec::new();
    let mut bytes = text.bytes();
    while let Some(byte) = bytes.next() {
        if byte == b'%' {
            let pair = [bytes.next().unwrap_or(b'0'), bytes.next().unwrap_or(b'0')];
            let hex = std::str::from_utf8(&pair).unwrap_or("00");
            out.push(u8::from_str_radix(hex, 16).unwrap_or(b'?'));
        } else {
            out.push(byte);
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The keeper's wire in the world, and the seeds it has given.
pub(super) struct Fake(pub(super) World, pub(super) u64);

impl Wire for Fake {
    fn seed(&mut self) -> Result<Seed, String> {
        self.1 += 1;
        let mut seed = [0_u8; 32];
        seed[..8].copy_from_slice(&self.1.to_be_bytes());
        Ok(Seed(seed))
    }

    fn http(&mut self, id: HttpId, request: Request, back: Back) {
        let world = self.0.clone();
        tokio::spawn(async move {
            let answer = world.answer(&request).await;
            drop(back.send(Mail::Input(Input::Http { id, answer })).await);
        });
    }

    fn listen(&mut self, attempt: AttemptId, back: Back) -> AbortHandle {
        let held = tokio::spawn(std::future::pending::<()>()).abort_handle();
        let world = self.0.clone();
        let handle = held.clone();
        tokio::spawn(async move {
            let port = {
                let mut state = world.state.lock().await;
                state.next += 1;
                let port = 40_000 + u16::try_from(state.next % 20_000).unwrap();
                state
                    .ports
                    .insert(port, (attempt.clone(), back.clone(), handle));
                port
            };
            let port = Ok(port);
            drop(
                back.send(Mail::Input(Input::Listening { attempt, port }))
                    .await,
            );
        });
        held
    }

    async fn save(&mut self, stored: Option<Stored>) -> Result<(), String> {
        let mut state = self.0.state.lock().await;
        if state.disk_full {
            return Err("account.json: no space left on device".to_owned());
        }
        state.saved.push(stored);
        Ok(())
    }

    /// The file as the last write left it: the keeper's own, or another process's the test made.
    async fn load(&mut self) -> Result<Option<Stored>, String> {
        let state = self.0.state.lock().await;
        Ok(state.saved.last().cloned().flatten())
    }
}

impl World {
    /// The issuer's answer to `request` at the paused clock's moment; a device code's pending
    /// ask held until the person answers or [`HOLD`] passes, then asked again.
    async fn answer(&self, request: &Request) -> Result<Response, String> {
        let target = request
            .url
            .strip_prefix(ISSUER)
            .ok_or("not the issuer's address")?;
        let (method, body) = match &request.form {
            Some(form) => ("POST", form.as_str()),
            None => ("GET", ""),
        };
        let mut held = false;
        loop {
            let answered = self.answered.notified();
            let (status, text) = {
                let mut state = self.state.lock().await;
                if state.issuer.is_down() {
                    return Err("connection refused".to_owned());
                }
                let unix_s = (WALL_MS / 1000) + state.started.elapsed().as_secs();
                let expose = localixd_account::secrets::Secret::expose;
                let authorization =
                    (request.access.as_ref()).map(|token| format!("DPoP {}", token.expose()));
                let presented = localixd_conformance::issuer::Presented {
                    authorization: authorization.as_deref(),
                    dpop: request.dpop.as_ref().map(expose),
                    // Asked again while held: the proof was taken the first time.
                    again: held,
                };
                state
                    .issuer
                    .answer((method, target), body, presented, unix_s)
            };
            if held || !text.contains("authorization_pending") {
                let body = text.into_bytes();
                return Ok(Response { status, body });
            }
            held = true;
            tokio::select! {
                () = answered => {}
                () = tokio::time::sleep(HOLD) => {}
            }
        }
    }
}
