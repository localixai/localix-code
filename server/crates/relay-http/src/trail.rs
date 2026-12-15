//! The relay's log lines (docs/RELAY.md, "What the relay sees and logs"): short ids, close codes
//! and refusal reasons, never a hello, a token or a frame. One function per line keeps the
//! callers' control flow plain and every field the relay writes in one place.

use relay_domain::{Close, DeviceId};

/// A device's proof was accepted on `endpoint`.
pub(crate) fn proved(endpoint: &str, device: &DeviceId) {
    tracing::info!(endpoint, device = device.short(), "a device proved its key");
}

/// A guest came on `endpoint`: no key to name, and its address is not logged.
pub(crate) fn guest(endpoint: &str) {
    tracing::info!(endpoint, "a guest came");
}

/// A proof on `endpoint` failed and the socket closes with `why`.
pub(crate) fn unproved(endpoint: &str, why: Close) {
    tracing::info!(endpoint, close = why.code(), "a proof failed");
}

/// A bearer token was refused for `reason`.
pub(crate) fn refused(reason: &str) {
    tracing::info!(refusal = reason, "a bearer token was refused");
}

/// A machine's link ended with `why`.
pub(crate) fn link_ended(device: &DeviceId, why: Close) {
    tracing::info!(
        endpoint = "link",
        device = device.short(),
        close = why.code(),
        "a link ended"
    );
}

/// A page's enrolment socket ended with `why`.
pub(crate) fn page_enrol_ended(device: &DeviceId, why: Close) {
    tracing::info!(
        endpoint = "enroll",
        device = device.short(),
        close = why.code(),
        "a page's enrolment ended"
    );
}

/// A client's connect found no stream and closes with `why`.
pub(crate) fn no_stream(client: &DeviceId, why: Close) {
    tracing::info!(
        endpoint = "connect",
        device = client.short(),
        close = why.code(),
        "no stream"
    );
}

/// A paired stream ended; `why` is how the client's end closes.
pub(crate) fn stream_ended(client: &DeviceId, machine: &DeviceId, why: Close) {
    tracing::info!(
        client = client.short(),
        machine = machine.short(),
        close = why.code(),
        "a stream ended"
    );
}
