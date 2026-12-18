//! Server-Sent Events streaming and `patient` upgrade for Streamable HTTP MCP requests:
//! bounded channels only (S6) and `tokio::time::sleep` keepalive comments (E5).

use std::convert::Infallible;
use std::pin::Pin;
use std::time::Duration;

use axum::body::Body as HttpBody;
use axum::http::HeaderValue;
use axum::http::header::{CACHE_CONTROL, CONTENT_TYPE};
use axum::response::Response;
use futures::stream::unfold;
use localixd_mcp::{Body, Era, Request};
use serde_json::Value;
use tokio::sync::mpsc::{Receiver, Sender, channel};

use crate::Shared;
use crate::auth::Caller;
use crate::http::answer;

/// Bounded SSE event queue depth per streaming request (S6).
const STREAM_QUEUE: usize = 64;
/// Interval between `: alive` SSE comments keeping proxies from timing out idle responses.
const KEEPALIVE: Duration = Duration::from_secs(25);

enum Event {
    Message(Value),
    Alive,
}

impl Event {
    fn render(&self) -> String {
        match self {
            Self::Message(message) => format!("event: message\ndata: {message}\n\n"),
            Self::Alive => ": alive\n\n".to_owned(),
        }
    }
}

type Running = Pin<Box<dyn Future<Output = ()> + Send>>;

async fn drive(shared: Shared, request: Request, era: Era, caller: Caller, events: Sender<Event>) {
    let progress = events.clone();
    let notify = move |notification: Value| {
        let _full = progress.try_send(Event::Message(notification));
    };
    let body = answer(&shared, request, era, &caller, &notify).await;
    match body {
        Body::Reply(reply) => {
            let _gone = events.send(Event::Message(reply)).await;
        }
        Body::Accepted => {}
        Body::Listen(ack) => {
            if events.send(Event::Message(ack)).await.is_err() {
                return;
            }
            loop {
                tokio::time::sleep(KEEPALIVE).await;
                if events.send(Event::Alive).await.is_err() {
                    return;
                }
            }
        }
    }
}

async fn next_chunk(
    mut state: (Option<Running>, Receiver<Event>),
) -> Option<(
    Result<String, Infallible>,
    (Option<Running>, Receiver<Event>),
)> {
    loop {
        let (running, events) = (&mut state.0, &mut state.1);
        tokio::select! {
            biased;
            event = events.recv() => return event.map(|ev| (Ok(ev.render()), state)),
            () = tokio::time::sleep(KEEPALIVE) => {
                return Some((Ok(Event::Alive.render()), state));
            }
            () = async {
                if let Some(fut) = running.as_mut() {
                    fut.await;
                }
            }, if running.is_some() => {
                state.0 = None;
            }
        }
    }
}

fn streaming(state: (Option<Running>, Receiver<Event>)) -> Response {
    let mut response = Response::new(HttpBody::from_stream(unfold(state, next_chunk)));
    let headers = response.headers_mut();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("text/event-stream"));
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert("x-accel-buffering", HeaderValue::from_static("no"));
    response
}

/// Immediately returns an SSE stream driving `request` (for progress or subscriptions).
pub(crate) fn response(shared: Shared, request: Request, era: Era, caller: Caller) -> Response {
    let (tx, rx) = channel(STREAM_QUEUE);
    let running: Running = Box::pin(drive(shared, request, era, caller, tx));
    streaming((Some(running), rx))
}

/// Waits up to `patience` for a JSON reply; if the call is still running, upgrades seamlessly to
/// an SSE stream with keepalive comments until completion.
pub(crate) async fn patient(
    shared: Shared,
    request: Request,
    era: Era,
    caller: Caller,
    patience: Duration,
) -> Result<Value, Box<Response>> {
    let (tx, mut rx) = channel(STREAM_QUEUE);
    let mut running: Running = Box::pin(drive(shared, request, era, caller, tx));
    let soon = async {
        let mut done = false;
        loop {
            tokio::select! {
                biased;
                event = rx.recv() => match event {
                    Some(Event::Message(reply)) => return Some(reply),
                    Some(Event::Alive) => {}
                    None => return None,
                },
                () = &mut running, if !done => done = true,
            }
        }
    };
    match tokio::time::timeout(patience, soon).await {
        Ok(Some(reply)) => Ok(reply),
        Ok(None) => Err(Box::new(streaming((None, rx)))),
        Err(_still_running) => Err(Box::new(streaming((Some(running), rx)))),
    }
}
