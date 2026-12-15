//! The fake issuer on a loopback port, for the black-box cases. One hub thread owns the
//! [`Issuer`] (nothing locks); an accept thread reads each request off its socket and hands it
//! over. A device code's ask that would be `authorization_pending` is held until the person's
//! answer (a case calling [`Served::approve`]) or the hold's end, as the Localix Account server
//! holds one for up to 30 s, so the daemon's next ask follows at once. [`Served::down`] stops
//! answering: every request then ends with the connection closed unanswered.

use std::net::{TcpListener, TcpStream};
use std::sync::mpsc::{Receiver, RecvTimeoutError, SyncSender, sync_channel};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use super::http::{Head, answer, answer_with, thread};
use super::{FOUND, Issuer};
use crate::Failure;

type Change = Box<dyn FnOnce(&mut Issuer) + Send>;

enum ToHub {
    Request {
        socket: TcpStream,
        method: String,
        target: String,
        body: String,
        authorization: Option<String>,
        dpop: Option<String>,
    },
    Change(Change),
}

/// The fake issuer, served.
#[derive(Debug, Clone)]
pub struct Served {
    url: String,
    hub: SyncSender<ToHub>,
}

impl std::fmt::Debug for ToHub {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("ToHub")
    }
}

/// The fake issuer on `127.0.0.1:<a free port>`, holding a device code's ask up to `hold`.
///
/// # Errors
/// A [`Failure`] when no port or thread could be had.
pub fn serve(hold: Duration) -> Result<Served, Failure> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|error| Failure(error.to_string()))?;
    let port = listener
        .local_addr()
        .map_err(|error| Failure(error.to_string()))?
        .port();
    let url = format!("http://127.0.0.1:{port}");
    let (hub, inbox) = sync_channel(64);
    let issuer = Issuer::new(&url);
    thread("issuer-hub", move || run(issuer, &inbox, hold))?;
    let to_hub = hub.clone();
    thread("issuer-accept", move || {
        for socket in listener.incoming().flatten() {
            let to_hub = to_hub.clone();
            let _ = thread("issuer-read", move || read(socket, &to_hub));
        }
    })?;
    Ok(Served { url, hub })
}

fn read(mut socket: TcpStream, hub: &SyncSender<ToHub>) {
    let Some(head) = Head::read(&mut socket) else {
        return;
    };
    let body = if head.method == "POST" {
        head.body(&mut socket).unwrap_or_default()
    } else {
        Vec::new()
    };
    let body = String::from_utf8_lossy(&body).into_owned();
    let authorization = head.header("authorization").map(str::to_owned);
    let dpop = head.header("dpop").map(str::to_owned);
    let _ = hub.send(ToHub::Request {
        socket,
        method: head.method,
        target: head.path,
        body,
        authorization,
        dpop,
    });
}

struct Held {
    socket: TcpStream,
    target: String,
    body: String,
    authorization: Option<String>,
    dpop: Option<String>,
    /// Answered once already and held: its proof was taken then.
    again: bool,
    until: Instant,
}

fn unix_s() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |since| since.as_secs())
}

fn run(mut issuer: Issuer, inbox: &Receiver<ToHub>, hold: Duration) {
    let mut waiting: Vec<Held> = Vec::new();
    let mut down = false;
    loop {
        let next = waiting.iter().map(|request| request.until).min();
        let message = match next {
            Some(until) => inbox.recv_timeout(until.saturating_duration_since(Instant::now())),
            None => inbox
                .recv()
                .map_err(|_closed| RecvTimeoutError::Disconnected),
        };
        match message {
            Ok(ToHub::Request {
                socket,
                method,
                target,
                body,
                authorization,
                dpop,
            }) => {
                if down || issuer.is_down() {
                    down = true;
                    continue;
                }
                let held_until = Instant::now() + hold;
                waiting.push(Held {
                    socket,
                    target: format!("{method} {target}"),
                    body,
                    authorization,
                    dpop,
                    again: false,
                    until: held_until,
                });
            }
            Ok(ToHub::Change(change)) => change(&mut issuer),
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        down = issuer.is_down();
        let now = Instant::now();
        waiting.retain_mut(|request| {
            let (method, target) = request.target.split_once(' ').unwrap_or(("GET", ""));
            let presented = super::Presented {
                authorization: request.authorization.as_deref(),
                dpop: request.dpop.as_deref(),
                again: request.again,
            };
            let (status, body) =
                issuer.answer((method, target), &request.body, presented, unix_s());
            request.again = true;
            let pending = body.contains("\"authorization_pending\"");
            if pending && request.until > now && !down {
                issuer.unask();
                return true;
            }
            if !down {
                if status == FOUND {
                    let to = format!("location: {body}\r\n");
                    answer_with(&mut request.socket, FOUND, "", &to);
                } else {
                    answer(&mut request.socket, status, &body);
                }
            }
            false
        });
    }
}

impl Served {
    /// The issuer's address, for `daemon.toml`'s `[account] issuer`.
    #[must_use]
    pub fn url(&self) -> &str {
        &self.url
    }

    /// `change` run on the fake's state, its result returned.
    ///
    /// # Panics
    /// When the hub thread is gone (a broken fixture).
    pub fn with<R: Send + 'static>(
        &self,
        change: impl FnOnce(&mut Issuer) -> R + Send + 'static,
    ) -> R {
        let (reply, answer) = sync_channel(1);
        let change: Change = Box::new(move |issuer| {
            let _ = reply.send(change(issuer));
        });
        self.hub
            .send(ToHub::Change(change))
            .expect("the fake issuer's hub runs");
        answer.recv().expect("the fake issuer's hub answers")
    }

    /// The person approves the device code `user_code`.
    pub fn approve(&self, user_code: &str) {
        let user_code = user_code.to_owned();
        self.with(move |issuer| issuer.approve(&user_code));
    }

    /// Where a browser that opened `authorize` is sent back (see [`Issuer::browser`]).
    #[must_use]
    pub fn browser(&self, authorize: &str) -> Option<String> {
        let authorize = authorize.to_owned();
        self.with(move |issuer| issuer.browser(&authorize))
    }

    /// The issuer stops answering, from now on.
    pub fn down(&self) {
        self.with(Issuer::go_down);
    }

    /// Every request asked so far.
    #[must_use]
    pub fn asked(&self) -> Vec<String> {
        self.with(|issuer| issuer.asked().to_vec())
    }
}
