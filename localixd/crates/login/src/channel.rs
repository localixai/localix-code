//! The channel a login keys: two AES-256-GCM directions in e2e's sealed frames (`flags || body`,
//! Noise's counter nonce, a rekey every 2^20 messages), each under its own key, derived from
//! OPAQUE's session key bound to the login's transcript:
//!
//! ```text
//! salt = SHA-256(u32be(len KE1) || KE1 || u32be(len KE2) || KE2 || u32be(len KE3) || KE3)
//! prk  = HKDF-Extract-SHA-256(salt, session_key)
//! client to daemon = HKDF-Expand(prk, "localixd login v1 client to daemon", 32)
//! daemon to client = HKDF-Expand(prk, "localixd login v1 daemon to client", 32)
//! ```
//!
//! The session key already depends on KE1 and KE2 (3DH's preamble); the salt binds KE3 too and
//! names this use, so the keys belong to this one login. A browser derives the same with
//! `WebCrypto`'s SHA-256 and HKDF. e2e already offers the seam (`CipherState::new`,
//! `FrameChannel::new`), so it is not changed.

use hkdf::Hkdf;
use localixd_e2e::{CipherState, FrameChannel, FrameOptions, KEY_BYTES};
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

/// HKDF's info for the client's direction.
const CLIENT_TO_DAEMON: &[u8] = b"localixd login v1 client to daemon";
/// HKDF's info for the daemon's direction.
const DAEMON_TO_CLIENT: &[u8] = b"localixd login v1 daemon to client";

/// Which end of the channel this is: each sends under its own direction's key.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    /// The device that logged in.
    Client,
    /// The daemon.
    Daemon,
}

/// One end of the channel a login keyed, from its session key and its three messages in order
/// (KE1, KE2, KE3). Both ends given the same make channels that open each other's frames.
#[must_use]
pub fn channel(
    session_key: &[u8],
    transcript: [&[u8]; 3],
    side: Side,
    options: FrameOptions,
) -> FrameChannel {
    let mut hash = Sha256::new();
    for message in transcript {
        // A login's messages are a few hundred bytes; a `u32` holds any.
        let length = u32::try_from(message.len()).unwrap_or(u32::MAX);
        hash.update(length.to_be_bytes());
        hash.update(message);
    }
    let salt = hash.finalize();
    let hkdf = Hkdf::<Sha256>::new(Some(&salt), session_key);
    let mut to_daemon = Zeroizing::new([0_u8; KEY_BYTES]);
    let mut to_client = Zeroizing::new([0_u8; KEY_BYTES]);
    // HKDF-SHA256 expands up to 8160 bytes; 32 always fit.
    let expanded = hkdf
        .expand(CLIENT_TO_DAEMON, &mut to_daemon[..])
        .and_then(|()| hkdf.expand(DAEMON_TO_CLIENT, &mut to_client[..]));
    debug_assert!(expanded.is_ok(), "HKDF-SHA256 refused 32 bytes");
    let (send, receive) = match side {
        Side::Client => (to_daemon, to_client),
        Side::Daemon => (to_client, to_daemon),
    };
    FrameChannel::new(CipherState::new(&send), CipherState::new(&receive), options)
}
