//! A test browser's byte streams to the machine's ports (`docs/channels.md`, "Ports"): open one,
//! send on it, and wait for what the machine says of it.

use localixd_channels::{ChannelId, Heard};

use super::{Closed, Failure, Outcome, Session};

impl Session {
    /// Opens a `tcp` channel to `port` on the machine; its id, before the machine answers.
    pub(crate) fn open_port(&mut self, port: u16) -> Result<ChannelId, Failure> {
        self.open_stream_raw("tcp", format!(r#"{{"port":{port}}}"#).as_bytes())
    }

    /// Opens a byte stream to `service` with `params` as they are.
    pub(crate) fn open_stream_raw(
        &mut self,
        service: &str,
        params: &[u8],
    ) -> Result<ChannelId, Failure> {
        let id = self
            .dialled
            .open_stream(service, params)
            .map_err(|refused| Failure(format!("open {service}: {refused}")))?;
        self.flush()?;
        Ok(id)
    }

    /// Ends this browser's sending on byte stream `id`.
    pub(crate) fn end_stream(&mut self, id: ChannelId) -> Outcome {
        self.dialled
            .end_stream(id)
            .map_err(|refused| Failure(format!("end {id:?}: {refused}")))?;
        self.flush()
    }

    /// Sends `bytes` on byte stream `id`.
    pub(crate) fn send_bytes(&mut self, id: ChannelId, bytes: &[u8]) -> Outcome {
        self.dialled
            .send_bytes(id, bytes)
            .map_err(|refused| Failure(format!("send on {id:?}: {refused}")))?;
        self.flush()
    }

    /// The next thing the machine said of a byte stream; bytes are granted back as taken.
    pub(crate) fn stream_said(&mut self) -> Result<Heard, Failure> {
        loop {
            if let Some(heard) = self.streams.pop_front() {
                if let Heard::Bytes(id, bytes) = &heard {
                    self.dialled.taken(*id, bytes.len());
                    self.flush()?;
                }
                return Ok(heard);
            }
            if let Err(closed) = self.take_record()? {
                let closed: Closed = closed;
                return Err(Failure(format!("the stream closed: {closed:?}")));
            }
        }
    }
}
