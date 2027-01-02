//! The format's bytes of a file that is read as it goes; a piece that is held is read by `localixd_nets::wire`.

use std::io::{BufRead, Read as _};

use localixd_nets::wire::Torn;

use crate::fault::Unspoken;

/// A file read a field at a time: no more of it is held than one field, the most of which are a few megabytes.
pub(super) struct Stream<R> {
    from: R,
    /// The field read last.
    field: Vec<u8>,
}

impl<R: BufRead> Stream<R> {
    pub(super) fn new(from: R) -> Self {
        let field = Vec::new();
        Self { from, field }
    }

    /// The next number, and how many bytes it took; none where the file ends.
    pub(super) fn number(&mut self) -> Result<Option<(u64, u64)>, Unspoken> {
        let (mut out, mut took) = (0, 0);
        loop {
            let mut byte = [0];
            if self.from.read(&mut byte).map_err(|why| unread(&why))? == 0 {
                return if took == 0 {
                    Ok(None)
                } else {
                    Err(Torn::Short.into())
                };
            }
            if took == 10 {
                return Err(Torn::Endless.into());
            }
            out |= u64::from(byte[0] & 127) << (7 * took);
            took += 1;
            if byte[0] < 128 {
                return Ok(Some((out, took)));
            }
        }
    }

    /// What the next field is, how long, and how many bytes said so. Every field of a model and its net that matters here has a
    /// length; a plain number is passed over.
    pub(super) fn next(&mut self) -> Result<Option<(u64, u64, u64)>, Unspoken> {
        let Some((key, took)) = self.number()? else {
            return Ok(None);
        };
        let (long, more) = self.number()?.ok_or(Torn::Short)?;
        match key & 7 {
            0 => Ok(Some((0, 0, took + more))),
            2 => Ok(Some((key >> 3, long, took + more))),
            _ => Err(Torn::Unknown.into()),
        }
    }

    /// The field itself.
    pub(super) fn take(&mut self, long: u64) -> Result<&[u8], Unspoken> {
        self.field.clear();
        let mut part = self.from.by_ref().take(long);
        let came = part
            .read_to_end(&mut self.field)
            .map_err(|why| unread(&why))?;
        if came as u64 == long {
            Ok(&self.field)
        } else {
            Err(Torn::Short.into())
        }
    }
}

fn unread(why: &std::io::Error) -> Unspoken {
    Unspoken::read(format!("the net's file: {why}"))
}
