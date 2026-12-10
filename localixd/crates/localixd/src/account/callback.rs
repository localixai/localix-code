//! The loopback port a browser sign-in's answer comes to (RFC 8252 section 7.3): `127.0.0.1` on a
//! port the system picks, one path, `/callback`. Each request is read by the transport's head
//! reader, its query handed to the keeper, and answered with the plain page the machine chose,
//! then closed; any other path is `404`. A browser that never ends its head, or a keeper that
//! never answers, is cut off at its bound (S6). The port lives until the keeper closes it.

use std::time::Duration;

use localixd_account::Input;
use localixd_account::Page;
use localixd_contracts::ext::account::AttemptId;
use localixd_transport::{Response, read_request};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;

use super::wire::{Back, Mail};

/// The one path the port answers.
const PATH: &str = "/callback";

/// The query parameters of an answer (RFC 6749 section 4.1.2, RFC 9207's `iss`): the rest are
/// not read.
const PARAMS: [&str; 5] = ["code", "state", "iss", "error", "error_description"];

/// How long a browser may take to send its request's head.
const HEAD: Duration = Duration::from_secs(10);

/// How long a request waits for the keeper's page.
const PAGE: Duration = Duration::from_secs(30);

/// Listens for `attempt`, mailing the port (or why none), then every request at `/callback`.
pub(super) async fn serve(attempt: AttemptId, back: Back) {
    let listener = match TcpListener::bind(("127.0.0.1", 0)).await {
        Ok(listener) => listener,
        Err(error) => {
            let port = Err(format!("no loopback port: {error}"));
            drop(
                back.send(Mail::Input(Input::Listening { attempt, port }))
                    .await,
            );
            return;
        }
    };
    let port = listener
        .local_addr()
        .map(|address| address.port())
        .map_err(|error| format!("no loopback port: {error}"));
    let opened = port.is_ok();
    let listening = Input::Listening {
        attempt: attempt.clone(),
        port,
    };
    drop(back.send(Mail::Input(listening)).await);
    if !opened {
        return;
    }
    while let Ok((stream, _from)) = listener.accept().await {
        // Its own task: closing the port leaves a page being answered to finish.
        tokio::spawn(answer(stream, attempt.clone(), back.clone()));
    }
}

/// Reads one request and answers it.
async fn answer(stream: TcpStream, attempt: AttemptId, back: Back) {
    let Ok(Ok(request)) = tokio::time::timeout(HEAD, read_request(stream)).await else {
        return;
    };
    let head = request.head();
    if head.method() != "GET" || head.path() != PATH {
        drop(request.respond(&Response::text(404, "Not found.")).await);
        return;
    }
    let params = PARAMS
        .iter()
        .filter_map(|name| Some(((*name).to_owned(), head.param(name)?.to_owned())))
        .collect();
    let (page, shown) = oneshot::channel();
    let mailed = back.send(Mail::Callback {
        attempt,
        params,
        page,
    });
    let page = match mailed.await {
        Ok(()) => tokio::time::timeout(PAGE, shown)
            .await
            .ok()
            .and_then(Result::ok),
        Err(_gone) => None,
    };
    let page = page.unwrap_or(Page {
        status: 503,
        text: "The sign-in is not waiting any more. Go back to localixd.",
    });
    drop(
        request
            .respond(&Response::text(page.status, page.text))
            .await,
    );
}
