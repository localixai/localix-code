//! The TCP port: a listener whose requests are read and answered by `served`. Who a request is
//! comes from what it presents, never from its address: the caller's gate decides. Each connection
//! comes with its peer's address, which the caller checks against its allow list before reading
//! anything (that decision is the caller's, not this adapter's).

use std::io;
use std::net::SocketAddr;

use tokio::net::{TcpListener, TcpStream};

use crate::TransportError;

/// The daemon's TCP port.
#[derive(Debug)]
pub struct Tcp {
    listener: TcpListener,
}

impl Tcp {
    /// Listens on `hostname:port` (a port of 0 takes a free one).
    ///
    /// # Errors
    /// [`TransportError::Bind`] when the address is taken or not this machine's.
    pub async fn bind(hostname: &str, port: u16) -> Result<Self, TransportError> {
        let address = if hostname.contains(':') {
            format!("[{hostname}]:{port}")
        } else {
            format!("{hostname}:{port}")
        };
        let listener = TcpListener::bind(&address)
            .await
            .map_err(|source| TransportError::Bind { address, source })?;
        Ok(Self { listener })
    }

    /// The port taken.
    ///
    /// # Errors
    /// What the system said.
    pub fn port(&self) -> io::Result<u16> {
        self.listener.local_addr().map(|address| address.port())
    }

    /// The next connection and its peer's address, its request not read yet
    /// (`served::read_request`). What is written to it goes at once: a message is written whole,
    /// so there is no more of it to wait for, and one held back until the peer acknowledged the
    /// one before would come up to a delayed acknowledgement late.
    ///
    /// # Errors
    /// What the system said of the accept.
    pub async fn accept(&self) -> io::Result<(TcpStream, SocketAddr)> {
        let (stream, peer) = self.listener.accept().await?;
        // A peer gone since is found out by reading its request.
        let _gone = stream.set_nodelay(true);
        Ok((stream, peer))
    }
}
