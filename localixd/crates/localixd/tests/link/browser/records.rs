//! How a test browser takes the daemon's records: each opened, its lines kept for reading and what
//! it says of byte streams kept apart, and what it called for sent at once.

use localixd_channels::Heard;
use localixd_conformance::{Closed, Failure, Outcome};

use super::{Session, e2e, next};

impl Session {
    /// Opens the next record: its lines kept for reading, what it says of byte streams kept apart,
    /// and what it called for (a channel's answer, credit) sent at once, as the page's carrier does.
    pub(super) fn take_record(&mut self) -> Result<Result<(), Closed>, Failure> {
        let frame = match next(&mut self.stream)? {
            Ok(frame) => frame,
            Err(closed) => return Ok(Err(closed)),
        };
        let record = self
            .channel
            .open(frame)
            .map_err(|error| e2e(&error))?
            .into_vec();
        let heard = self
            .dialled
            .receive(&record)
            .map_err(|broken| Failure(format!("a record: {broken}")))?;
        self.flush()?;
        for one in heard {
            match one {
                Heard::Line(body) => self.unread.push_back(body),
                Heard::Ended => {}
                other @ (Heard::Accepted(_)
                | Heard::Bytes(..)
                | Heard::Done(_)
                | Heard::Closed(..)) => {
                    self.streams.push_back(other);
                }
            }
        }
        Ok(Ok(()))
    }

    /// Seals and sends every record that waits.
    pub(super) fn flush(&mut self) -> Outcome {
        while let Some(record) = self.dialled.next_record() {
            self.seal(&record)?;
        }
        Ok(())
    }
}
