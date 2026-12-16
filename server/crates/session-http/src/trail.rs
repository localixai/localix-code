//! The interface's own log lines: a refusal's reason, never a cookie, a token, a code, a state or
//! an email (docs/SESSION.md, "What the service keeps, sees and logs"). One function per line
//! keeps the routes' control flow plain.

/// The store did not answer `endpoint`.
pub(crate) fn store_down(endpoint: &str) {
    tracing::warn!(endpoint, "the store does not answer");
}

/// A sign-in could not start: the issuer's discovery is not read.
pub(crate) fn no_discovery() {
    tracing::warn!("sign-in refused: the issuer's discovery is not read");
}

/// A page's change came without the same-origin headers.
pub(crate) fn cross_site(endpoint: &str) {
    tracing::info!(endpoint, "a change refused: not from the page's origin");
}

/// The issuer's logout token was refused.
pub(crate) fn logout_refused() {
    tracing::info!("a logout token refused");
}
