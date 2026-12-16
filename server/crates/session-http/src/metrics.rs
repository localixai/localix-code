//! The service's metrics in Prometheus' text format (docs/SESSION.md, "What the service keeps,
//! sees and logs"): requests counted by endpoint and status, with no id; on their own loopback
//! listener.

use crate::App;
use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderValue, Response, header};
use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::sync::{Arc, Mutex, PoisonError};

/// Requests by endpoint and status.
#[derive(Default)]
pub(crate) struct Metrics(Mutex<BTreeMap<(&'static str, u16), u64>>);

impl Metrics {
    /// One answer of `status` to `endpoint`.
    pub(crate) fn count(&self, endpoint: &'static str, status: u16) {
        let mut counts = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        *counts.entry((endpoint, status)).or_default() += 1;
    }

    /// The text format.
    pub(crate) fn render(&self) -> String {
        let mut out = String::from(
            "# HELP session_requests_total Requests answered, by endpoint and status.\n# TYPE session_requests_total counter\n",
        );
        let counts = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        for ((endpoint, status), n) in counts.iter() {
            let _written = writeln!(
                out,
                "session_requests_total{{endpoint=\"{endpoint}\",status=\"{status}\"}} {n}"
            );
        }
        out
    }
}

/// `GET /metrics`.
pub(crate) async fn render(State(app): State<Arc<App>>) -> Response<Body> {
    let mut response = Response::new(Body::from(app.metrics.render()));
    let kind = HeaderValue::from_static("text/plain; version=0.0.4");
    response.headers_mut().insert(header::CONTENT_TYPE, kind);
    response
}
