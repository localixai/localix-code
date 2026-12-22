//! A test browser that paired and has not spoken yet: its third message sent, its first record,
//! which opens its `acp` channel (docs/channels.md), held back until the case says so.

use localixd_channels::Dialled;
use localixd_conformance::{Closed, Failure, StreamEnd};
use localixd_e2e::wire::Header;
use localixd_e2e::xx::XxInitiator;
use localixd_e2e::{FrameOptions, Nameplate, PairingCode, Psk, PublicKey, Start};
use serde_json::{Value, json};

use super::{Attempt, Browser, Session, e2e, initialize, next};

/// A pairing done, its stream silent.
pub(crate) struct Silent {
    session: Session,
    /// The daemon's key, as its message 2 proved it.
    pub(crate) daemon: PublicKey,
    first: Value,
    record: Vec<u8>,
}

impl Browser {
    /// Pairs under `code` and says nothing after the third message.
    pub(crate) fn pair_silently(
        &self,
        stream: StreamEnd,
        code: &PairingCode,
    ) -> Result<Silent, Failure> {
        let keys = code.keys();
        self.prove(stream, keys.nameplate, &keys.psk)?
            .map_err(|closed| Failure(format!("closed, not paired: {closed:?}")))
    }

    /// The pairing's three messages; or the close before the third.
    pub(super) fn prove(
        &self,
        mut stream: StreamEnd,
        nameplate: Nameplate,
        psk: &Psk,
    ) -> Result<Result<Silent, Closed>, Failure> {
        let header = Header::Pair(nameplate);
        let prologue = header.prologue();
        let (awaiting, first) = XxInitiator::new(Start::new(&self.keys, &prologue), psk)
            .and_then(|start| start.write_first(&[]))
            .map_err(|error| e2e(&error))?;
        stream.send(&header.frame(&first));
        let second = match next(&mut stream)? {
            Ok(frame) => frame,
            Err(closed) => return Ok(Err(closed)),
        };
        let (confirming, _empty) = awaiting.read_second(&second).map_err(|error| e2e(&error))?;
        let daemon = confirming.remote_static().map_err(|error| e2e(&error))?;
        let name = json!({ "name": "Test browser" }).to_string();
        let (session, third) = confirming
            .write_third(name.as_bytes())
            .map_err(|error| e2e(&error))?;
        stream.send(&third);
        // A pairing's device opens its `acp` channel in its first record (docs/channels.md).
        let first = initialize();
        let (dialled, record) = Dialled::open(b"", first.to_string().as_bytes())
            .map_err(|refused| Failure(format!("the first record: {refused}")))?;
        let channel = session.into_channel(FrameOptions::records());
        Ok(Ok(Silent {
            session: Session::new(stream, channel, dialled),
            daemon,
            first,
            record,
        }))
    }
}

impl Silent {
    /// Sends the first record: the `acp` channel opened with `initialize`.
    pub(crate) fn speak(self) -> Result<Attempt, Failure> {
        let mut session = self.session;
        session.seal(&self.record)?;
        session.asked(&self.first);
        Ok(match session.answer(0)? {
            Ok(answer) => {
                session.initialized = answer;
                Attempt::Served(Box::new(session))
            }
            Err(closed) => Attempt::Closed(closed),
        })
    }
}
