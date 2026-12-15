//! One connection to another machine of the account through the relay (`docs/link.md`,
//! "Connecting to a machine"): `/v1/connect/<device>` dialled with the account's token and
//! admitted with this device's proof, binary frames only from then on. The relay closes it 4404
//! when the machine is not online or is another account's, and does not say which.

use localixd_contracts::ext::machines::MachineId;
use localixd_contracts::relay::{RelayUrl, close};
use localixd_transport::{
    CLIENT_MESSAGE_BYTES, DialError, StreamEnd, StreamFrames, StreamSender, dial_stream,
};

use super::Admission;
use super::admit::dial_to;

/// What the relay's 401 says: the account's token is not one it takes.
pub(crate) const TOKEN_REFUSED: &str = "the relay refused the account's token (401)";

/// Why a machine could not be reached, or stopped being.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Unreached {
    /// The relay says the machine is not online for this account (4404).
    Offline,
    /// The relay refused the account's token (401).
    Token,
    /// Anything else, in words.
    Failed(String),
}

impl Unreached {
    /// What a person is told.
    pub(crate) fn words(&self, device: &MachineId) -> String {
        match self {
            Self::Offline => format!("machine {device} is not online for this account"),
            Self::Token => TOKEN_REFUSED.to_owned(),
            Self::Failed(why) => format!("machine {device}: {why}"),
        }
    }

    /// How a stream that ended reads.
    pub(crate) fn of_end(end: Option<StreamEnd>) -> Self {
        match end {
            Some(StreamEnd::Peer { code, .. }) if code == close::OFFLINE => Self::Offline,
            Some(StreamEnd::Peer { code, reason } | StreamEnd::Here { code, reason }) => {
                Self::Failed(if reason.is_empty() {
                    format!("closed ({code})")
                } else {
                    format!("closed ({code} {reason})")
                })
            }
            Some(StreamEnd::Failed) | None => Self::Failed("the connection failed".to_owned()),
        }
    }
}

/// The socket to `device`, admitted, its two halves.
///
/// # Errors
/// [`Unreached`] when the relay does not let it through.
pub(crate) async fn connect(
    relay: &RelayUrl,
    token: &str,
    admission: &Admission,
    device: &MachineId,
) -> Result<(StreamSender, StreamFrames), Unreached> {
    let url = relay.connect(device.as_str());
    let admit = |challenge: &str| admission.answer(token, challenge, None);
    match dial_stream(dial_to(&url, token, &admit, CLIENT_MESSAGE_BYTES)).await {
        Ok(socket) => Ok(socket.split()),
        Err(DialError::Refused { status: 401 }) => Err(Unreached::Token),
        Err(DialError::Closed { code }) if code == close::OFFLINE => Err(Unreached::Offline),
        Err(DialError::Protocol) => Err(Unreached::Failed(
            localixd_link::PROTOCOL_REFUSED.to_owned(),
        )),
        Err(error @ (DialError::Refused { .. } | DialError::Closed { .. })) => {
            Err(Unreached::Failed(error.to_string()))
        }
        Err(DialError::Failed(why)) => Err(Unreached::Failed(why)),
    }
}
