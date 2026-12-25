//! What a device's two-way byte channel reaches on this machine (`docs/channels.md`, "Ports",
//! "Screens"): a port of the loopback, or the live screen of one of the machine's devices, which is
//! another program's input and output (`crate::twin`). Dialled once the device may; from there
//! both are read and written alike ([`super::ports`]).

use std::net::{Ipv4Addr, Ipv6Addr, SocketAddr};
use std::time::Duration;

use localixd_contracts::ext::screens::ScreenId;
use localixd_process::Life;
use serde::Deserialize;
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::net::TcpStream;

use super::streams::Refusal;
use crate::twin::{Twin, View};

/// How long a port has to answer before the channel is refused.
const CONNECT_WITHIN: Duration = Duration::from_secs(5);
const BAD: Refusal = (400, "bad params");
/// A port nothing answers on.
const NOTHING: Refusal = (502, "nothing answers on the port");
/// A device whose program is not here.
const NO_SCREEN: Refusal = (502, "the screen could not be opened");

/// Where a channel goes.
pub(super) enum Way {
    /// A port, from 1 to 65 535.
    Port(u16),
    /// A device's screen.
    Screen(ScreenId, Twin),
}

/// Reached: its bytes out, its bytes in, and the program they are of, where they are one's.
pub(super) struct Reached {
    pub(super) reading: Box<dyn AsyncRead + Send + Unpin>,
    pub(super) writing: Box<dyn AsyncWrite + Send + Unpin>,
    pub(super) life: Option<Life>,
}

#[derive(Deserialize)]
struct Port {
    port: u16,
}

#[derive(Deserialize)]
struct Screen {
    device: ScreenId,
}

impl Way {
    /// The port of `{"port": N}`.
    pub(super) fn port(params: &[u8]) -> Result<Self, Refusal> {
        match serde_json::from_slice(params) {
            Ok(Port { port }) if port > 0 => Ok(Self::Port(port)),
            Ok(_) | Err(_) => Err(BAD),
        }
    }

    /// The device of `{"device": id}`, whose screen `twin` shows.
    pub(super) fn screen(params: &[u8], twin: &Twin) -> Result<Self, Refusal> {
        let Screen { device } = serde_json::from_slice(params).map_err(|_bad| BAD)?;
        Ok(Self::Screen(device, twin.clone()))
    }

    /// Reaches it, or why not.
    pub(super) async fn dial(self) -> Result<Reached, Refusal> {
        match self {
            Self::Port(port) => {
                // A server told to listen on `localhost` may stand on either of its addresses.
                let addresses = [
                    SocketAddr::from((Ipv4Addr::LOCALHOST, port)),
                    SocketAddr::from((Ipv6Addr::LOCALHOST, port)),
                ];
                let dialled = TcpStream::connect(&addresses[..]);
                let socket = tokio::time::timeout(CONNECT_WITHIN, dialled)
                    .await
                    .map_err(|_late| NOTHING)?
                    .map_err(|_refused| NOTHING)?;
                drop(socket.set_nodelay(true));
                let (reading, writing) = socket.into_split();
                Ok(Reached {
                    reading: Box::new(reading),
                    writing: Box::new(writing),
                    life: None,
                })
            }
            Self::Screen(device, twin) => {
                let View {
                    input,
                    output,
                    life,
                } = twin.view(&device).await.map_err(|_why| NO_SCREEN)?;
                Ok(Reached {
                    reading: Box::new(output),
                    writing: Box::new(input),
                    life: Some(life),
                })
            }
        }
    }
}
