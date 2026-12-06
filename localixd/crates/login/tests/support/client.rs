//! A client of the daemon's login in Rust, with opaque-ke's own client half over the daemon's
//! suite: what a test logs in with.

#![allow(dead_code, reason = "each test target uses part of the client")]

use localixd_e2e::{FrameChannel, FrameOptions};
use localixd_login::{Random, Side, Suite, channel};
use opaque_ke::{ClientLogin, ClientLoginFinishParameters, CredentialResponse};

/// The client's first message and the state it keeps.
pub(crate) struct Started {
    pub(crate) first: Vec<u8>,
    state: ClientLogin<Suite>,
}

/// Starts a login with `password`.
pub(crate) fn start(password: &str, random: &mut Random) -> Started {
    let started = ClientLogin::<Suite>::start(random, password.as_bytes()).unwrap();
    Started {
        first: started.message.serialize().to_vec(),
        state: started.state,
    }
}

/// The client's last message and its end of the channel, or `None` when the client itself
/// refused the daemon's answer (a wrong password is found here first).
pub(crate) fn finish(
    started: Started,
    password: &str,
    reply: &[u8],
    random: &mut Random,
) -> Option<(Vec<u8>, FrameChannel)> {
    let response = CredentialResponse::<Suite>::deserialize(reply).unwrap();
    let finished = started
        .state
        .finish(
            random,
            password.as_bytes(),
            response,
            ClientLoginFinishParameters::default(),
        )
        .ok()?;
    let last = finished.message.serialize().to_vec();
    let channel = channel(
        &finished.session_key,
        [&started.first, reply, &last],
        Side::Client,
        FrameOptions::default(),
    );
    Some((last, channel))
}
