//! Lines of a stream, each no longer than the daemon ever sends.

use tokio::io::{AsyncBufReadExt as _, AsyncRead, BufReader};

/// The most bytes of one line: the daemon's own limit of a message (AGENTS.md S6), and room for the
/// bytes a character takes past the unit that limit counts.
const MOST: usize = 3 * 64 * 1024 * 1024;

/// The lines of a stream. A read that was dropped is gone on with by the next.
#[derive(Debug)]
pub(crate) struct Lines<R> {
    from: BufReader<R>,
    line: Vec<u8>,
}

impl<R: AsyncRead + Unpin> Lines<R> {
    pub(crate) fn of(from: R) -> Self {
        Self {
            from: BufReader::new(from),
            line: Vec::new(),
        }
    }

    /// The next line that says anything; `None` at the end. A line that is no text is an error, and
    /// so is one past the limit.
    pub(crate) async fn next(&mut self) -> std::io::Result<Option<String>> {
        loop {
            let there = self.from.fill_buf().await?;
            if there.is_empty() {
                return Ok(None);
            }
            let end = there.iter().position(|b| *b == b'\n');
            let taken = end.map_or(there.len(), |at| at + 1);
            self.line.extend(there.iter().take(taken));
            self.from.consume(taken);
            if self.line.len() > MOST {
                return Err(std::io::ErrorKind::InvalidData.into());
            }
            if end.is_some() {
                let line = String::from_utf8(std::mem::take(&mut self.line));
                let line = line.map_err(|_no_text| std::io::ErrorKind::InvalidData)?;
                if !line.trim().is_empty() {
                    return Ok(Some(line));
                }
            }
        }
    }
}

#[cfg(test)]
#[path = "lines_tests.rs"]
mod tests;
