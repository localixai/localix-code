//! A request's body, read after its head: exactly the `content-length` it says, at most a bound
//! the caller names (S6). A body sent in chunks, or with no length, is not read: a listener that
//! takes bodies answers it `411`, one past the bound `413`.

use tokio::io::{AsyncRead, AsyncReadExt as _, AsyncWrite};

use super::Request;
use crate::TransportError;

/// What a request's body was found to be.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Body {
    /// Its bytes, all of them.
    Read(Vec<u8>),
    /// It says no length, or is sent in chunks: not read (`411`).
    NoLength,
    /// Its length is past the bound: not read (`413`).
    TooLarge,
}

impl<S> Request<S>
where
    S: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    /// Reads its body, when its `content-length` is at most `most` bytes.
    ///
    /// # Errors
    /// [`TransportError::Request`] when the connection closes before the body ends,
    /// [`TransportError::Answer`] when it fails.
    pub async fn body(&mut self, most: usize) -> Result<Body, TransportError> {
        if self.head.header("transfer-encoding").is_some() {
            return Ok(Body::NoLength);
        }
        let Some(length) = self
            .head
            .header("content-length")
            .and_then(|length| length.trim().parse::<usize>().ok())
        else {
            return Ok(Body::NoLength);
        };
        if length > most {
            return Ok(Body::TooLarge);
        }
        let mut body = std::mem::take(&mut self.rest);
        body.truncate(length);
        let had = body.len();
        body.resize(length, 0);
        let missing = body.get_mut(had..).unwrap_or_default();
        self.stream.read_exact(missing).await.map_err(|error| {
            if error.kind() == std::io::ErrorKind::UnexpectedEof {
                TransportError::Request("closed before its body ended".to_owned())
            } else {
                TransportError::Answer(error)
            }
        })?;
        Ok(Body::Read(body))
    }
}
