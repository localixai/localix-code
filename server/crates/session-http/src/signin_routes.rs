//! `GET /auth/signin` and `GET /auth/callback` (docs/SESSION.md, "Signing in"): a flow started
//! with its cookie and a `303` to the issuer; the flow taken out and its cookie cleared whatever
//! the issuer answered, and the session's cookie set when one was made.

use crate::answer::{counted, refusal, see_other, unavailable, with_cookie};
use crate::cookies::{self, Cookie};
use crate::{App, trail};
use axum::body::Body;
use axum::extract::rejection::QueryRejection;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, Response, StatusCode};
use serde::Deserialize;
use session_application::CallbackAsk;
use session_domain::SignInAsk;
use std::sync::Arc;

/// `GET /auth/signin`'s query.
#[derive(Deserialize)]
pub(crate) struct SignInQuery {
    provider: Option<String>,
    quiet: Option<String>,
    #[serde(rename = "return")]
    back: Option<String>,
}

/// `GET /auth/callback`'s query, as the issuer sends it.
#[derive(Deserialize, Default)]
pub(crate) struct CallbackQuery {
    state: Option<String>,
    code: Option<String>,
    error: Option<String>,
    iss: Option<String>,
}

/// `GET /auth/signin`.
pub(crate) async fn signin(
    State(app): State<Arc<App>>,
    query: Result<Query<SignInQuery>, QueryRejection>,
) -> Response<Body> {
    let answer = match query {
        Ok(Query(q)) => started(&app, &q).await,
        Err(_malformed) => refusal(StatusCode::BAD_REQUEST, "malformed"),
    };
    counted(&app, "signin", answer)
}

async fn started(app: &App, q: &SignInQuery) -> Response<Body> {
    let ask = SignInAsk::read(q.provider.as_deref(), q.quiet.as_deref(), q.back.as_deref());
    match app.service.start(ask).await {
        Ok(Some(started)) => {
            let flow = Cookie::flow(started.cookie, app.service.settings().flow);
            with_cookie(see_other(&started.location), &flow)
        }
        Ok(None) => {
            trail::no_discovery();
            unavailable()
        }
        Err(_down) => {
            trail::store_down("signin");
            unavailable()
        }
    }
}

/// `GET /auth/callback`.
pub(crate) async fn callback(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    query: Result<Query<CallbackQuery>, QueryRejection>,
) -> Response<Body> {
    let q = query.map_or_else(|_malformed| CallbackQuery::default(), |Query(q)| q);
    let ask = CallbackAsk {
        state: q.state,
        code: q.code,
        error: q.error,
        iss: q.iss,
    };
    let flow = cookies::read(&headers, cookies::FLOW);
    let old = cookies::read(&headers, cookies::SESSION);
    let landed = app
        .service
        .callback(flow.as_deref(), ask, old.as_deref())
        .await;
    let answer = match landed {
        Ok(landing) => {
            let to = see_other(&landing.location);
            match landing.session {
                Some((secret, left)) => with_cookie(to, &Cookie::session(secret, left)),
                None => to,
            }
        }
        Err(_down) => {
            trail::store_down("callback");
            unavailable()
        }
    };
    counted(&app, "callback", with_cookie(answer, &Cookie::clear_flow()))
}
