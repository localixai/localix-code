//! The relay's log lines (docs/RELAY.md, "What the relay sees and logs"): the endpoint, short ids,
//! close codes and refusal reasons, the client a refused token was issued to; never a hello, a
//! token, a ticket, a frame or a guest's address (R13). A refusal or an end a person meets as a
//! failure (a token refused, a proof that failed, no stream, a link ended by its token or the log)
//! is a `warn` naming what a reader needs to find it; what ends as it should (a client that left,
//! a link replaced, a restart) is `info`. One function per line keeps the callers' control flow
//! plain and every field the relay writes in one place.

use relay_domain::{Close, DeviceId};

/// Whether a socket closed with `why` met a failure, rather than ending as it should.
const fn failed(why: Close) -> bool {
    match why {
        Close::Normal | Close::Replaced | Close::Restarting | Close::Silent => false,
        Close::BinaryOnly
        | Close::BadHello
        | Close::TooLarge
        | Close::Proof
        | Close::Offline
        | Close::Limited
        | Close::NoPairing
        | Close::Untrusted
        | Close::Removed
        | Close::Token
        | Close::Expired
        | Close::Unavailable
        | Close::Enroll => true,
    }
}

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
    tracing::warn!(
        endpoint,
        close = why.code(),
        reason = why.reason(),
        "a proof failed"
    );
}

/// A bearer token on `endpoint` was refused for `reason`; `client` is the client it was issued to
/// and `device` the machine its grant's link opened under, when a key the relay holds signed it.
/// A request with no token at all is a probe more often than a person: `info`.
pub(crate) fn refused(
    endpoint: &str,
    reason: &str,
    client: Option<&str>,
    device: Option<&DeviceId>,
) {
    if reason == "no_token" {
        no_token(endpoint);
    } else {
        token_refused(endpoint, reason, client, device.map(DeviceId::short));
    }
}

fn no_token(endpoint: &str) {
    tracing::info!(endpoint, "a request came with no bearer token");
}

fn token_refused(endpoint: &str, reason: &str, client: Option<&str>, device: Option<&str>) {
    tracing::warn!(
        endpoint,
        refusal = reason,
        client,
        device,
        "a bearer token was refused"
    );
}

/// A request on `endpoint` was turned away for `reason` before any device was known: a ticket
/// unknown or for another socket, a page's token from another client's origin.
pub(crate) fn turned_away(endpoint: &str, reason: &str) {
    tracing::warn!(endpoint, refusal = reason, "a request was turned away");
}

/// A proven socket of `device` on `endpoint` was refused and closes with `why`.
pub(crate) fn socket_refused(endpoint: &str, device: &DeviceId, why: Close) {
    tracing::warn!(
        endpoint,
        device = device.short(),
        close = why.code(),
        reason = why.reason(),
        "a socket was refused"
    );
}

/// A machine's link ended with `why`.
pub(crate) fn link_ended(device: &DeviceId, why: Close) {
    ended("link", device, why, "a link ended");
}

/// A socket of `device` on `endpoint` ended with `why`: `warn` when it met a failure.
fn ended(endpoint: &str, device: &DeviceId, why: Close, what: &str) {
    if failed(why) {
        ended_badly(endpoint, device.short(), why, what);
    } else {
        ended_well(endpoint, device.short(), why, what);
    }
}

fn ended_badly(endpoint: &str, device: &str, why: Close, what: &str) {
    let (close, reason) = (why.code(), why.reason());
    tracing::warn!(endpoint, device, close, reason, "{what}");
}

fn ended_well(endpoint: &str, device: &str, why: Close, what: &str) {
    let (close, reason) = (why.code(), why.reason());
    tracing::info!(endpoint, device, close, reason, "{what}");
}

/// A machine's row in its account's computers could not be written: `what` it would have said.
pub(crate) fn computer_unwritten(device: &DeviceId, what: &str) {
    tracing::warn!(
        endpoint = "link",
        device = device.short(),
        what,
        "a computer's row could not be written"
    );
}

/// A page's enrolment socket ended with `why`.
pub(crate) fn page_enrol_ended(device: &DeviceId, why: Close) {
    ended("enroll", device, why, "a page's enrolment ended");
}

/// A client's socket on `endpoint` got no stream and closes with `why`; `device` is none for a
/// guest, which has no key to name.
pub(crate) fn no_stream(endpoint: &str, device: Option<&DeviceId>, why: Close) {
    tracing::warn!(
        endpoint,
        device = device.map(DeviceId::short),
        close = why.code(),
        reason = why.reason(),
        "no stream"
    );
}

/// A paired stream ended; `why` is how the client's end closes, `said` the end that closed it and
/// the code it gave, which `why` calls normal whatever it was (a `4400` is a record that broke).
pub(crate) fn stream_ended(
    client: &DeviceId,
    machine: &DeviceId,
    why: Close,
    said: Option<(&'static str, u16)>,
) {
    let (client, machine) = (client.short(), machine.short());
    if failed(why) {
        stream_failed(client, machine, why);
    } else {
        stream_closed(client, machine, why, said);
    }
}

fn stream_closed(client: &str, machine: &str, why: Close, said: Option<(&str, u16)>) {
    let (by, code) = said.unzip();
    tracing::info!(
        client,
        machine,
        close = why.code(),
        by,
        code,
        "a stream ended"
    );
}

fn stream_failed(client: &str, machine: &str, why: Close) {
    let (close, reason) = (why.code(), why.reason());
    tracing::warn!(client, machine, close, reason, "a stream ended");
}
