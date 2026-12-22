//! A request's body, read once its headers were admitted: whole, within the router's limit on its
//! size and within a time, so what a caller holds of the server's memory is bounded in both (S6).

use std::time::Duration;

use axum::body::Bytes;
use axum::extract::{FromRequest as _, Request};
use axum::http::StatusCode;
use axum::response::{IntoResponse as _, Response};
use localixd_mcp::error::INVALID_REQUEST;

use crate::reply::refusal;

/// How long an admitted caller has to send its body: 4 MiB in this is a slow phone's speed.
pub(crate) const BODY_WITHIN: Duration = Duration::from_secs(30);

/// `request`'s whole body, or the answer refusing it: `413` past the router's limit, `408` when
/// it is not whole `within` that time.
pub(crate) async fn read(request: Request, within: Duration) -> Result<Bytes, Box<Response>> {
    match tokio::time::timeout(within, Bytes::from_request(request, &())).await {
        Ok(Ok(body)) => Ok(body),
        Ok(Err(refused)) => Err(Box::new(refused.into_response())),
        Err(_late) => Err(Box::new(refusal(
            StatusCode::REQUEST_TIMEOUT,
            INVALID_REQUEST,
            "the body took too long to come",
        ))),
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "test code")]
mod tests {
    use std::io;

    use axum::body::Body;
    use axum::extract::DefaultBodyLimit;
    use futures::StreamExt as _;
    use futures::stream;

    use super::{Bytes, Duration, Request, StatusCode, read};
    use crate::MAX_BODY_BYTES;

    #[tokio::test]
    async fn a_body_past_the_routers_limit_is_refused_as_too_large() {
        let sent = |bytes: usize| {
            let mut request = Request::new(Body::from(vec![b' '; bytes]));
            DefaultBodyLimit::max(MAX_BODY_BYTES).apply(&mut request);
            read(request, Duration::from_secs(5))
        };
        assert_eq!(sent(MAX_BODY_BYTES).await.unwrap().len(), MAX_BODY_BYTES);
        let refused = sent(MAX_BODY_BYTES + 1).await.unwrap_err();
        assert_eq!(refused.status(), StatusCode::PAYLOAD_TOO_LARGE);
    }

    #[tokio::test]
    async fn a_whole_body_is_read_and_one_that_does_not_come_is_refused_in_time() {
        let whole = read(Request::new(Body::from("{}")), Duration::from_secs(5)).await;
        assert_eq!(whole.unwrap(), "{}");

        let started = stream::iter([Ok::<_, io::Error>(Bytes::from_static(b"{"))]);
        let held = Body::from_stream(started.chain(stream::pending()));
        let refused = read(Request::new(held), Duration::from_millis(20)).await;
        assert_eq!(refused.unwrap_err().status(), StatusCode::REQUEST_TIMEOUT);
    }
}
