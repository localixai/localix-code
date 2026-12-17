//! The adapters' own log lines: what the issuer or the relay did not answer or refused, with a
//! status and an OAuth error code, never a token, a code or a body. An issuer or a relay that does
//! not answer is an `error`, the operator's to hear of; a refusal is the caller's and `info`. One function per line keeps
//! the callers' control flow plain.

/// The discovery document names an issuer other than ours.
pub(crate) fn other_issuer(named: &str) {
    tracing::error!(named, "the discovery names another issuer");
}

/// The issuer did not answer.
pub(crate) fn issuer_silent(error: &reqwest::Error) {
    tracing::error!(%error, "the issuer did not answer");
}

/// The issuer's answer broke off.
pub(crate) fn issuer_broke(error: &reqwest::Error) {
    tracing::error!(%error, "the issuer's answer broke off");
}

/// The token endpoint refused, with its OAuth `error` if it named one.
pub(crate) fn token_refused(status: u16, error: Option<&str>) {
    tracing::info!(
        status,
        error = error.unwrap_or("-"),
        "the token endpoint refused"
    );
}

/// The relay did not answer.
pub(crate) fn relay_silent(error: &reqwest::Error) {
    tracing::error!(%error, "the relay did not answer");
}

/// The relay refused.
pub(crate) fn relay_refused(status: u16) {
    tracing::info!(status, "the relay refused");
}

/// The issuer's answer exceeded the byte cap.
pub(crate) fn issuer_too_large() {
    tracing::error!("the issuer's answer exceeded the size cap");
}

/// The relay's answer broke off.
pub(crate) fn relay_broke(error: &reqwest::Error) {
    tracing::error!(%error, "the relay's answer broke off");
}

/// The relay's answer exceeded the byte cap.
pub(crate) fn relay_too_large() {
    tracing::error!("the relay's answer exceeded the size cap");
}
