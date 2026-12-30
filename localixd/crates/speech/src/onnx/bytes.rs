//! The format's bytes, of a piece that is held and of a file that is read as it goes.

use std::io::{BufRead, Read as _};

use crate::fault::Unspoken;

pub(super) enum Field<'a> {
    Number(u64),
    Bytes(&'a [u8]),
    Four([u8; 4]),
}

pub(super) struct Fields<'a>(pub(super) &'a [u8]);

pub(super) const SHORT: &str = "the net's file ends too early";

impl<'a> Fields<'a> {
    pub(super) fn number(&mut self) -> Result<u64, Unspoken> {
        let mut out = 0;
        for at in 0..10 {
            let (&byte, rest) = self.0.split_first().ok_or(SHORT)?;
            self.0 = rest;
            out |= u64::from(byte & 127) << (7 * at);
            if byte < 128 {
                return Ok(out);
            }
        }
        Err("a number of the net's file never ends".into())
    }

    pub(super) fn bytes(&mut self, count: usize) -> Result<&'a [u8], Unspoken> {
        let (now, rest) = self.0.split_at_checked(count).ok_or(SHORT)?;
        self.0 = rest;
        Ok(now)
    }

    pub(super) fn next(&mut self) -> Result<Option<(u64, Field<'a>)>, Unspoken> {
        if self.0.is_empty() {
            return Ok(None);
        }
        let key = self.number()?;
        let field = match key & 7 {
            0 => Field::Number(self.number()?),
            1 => Field::Bytes(self.bytes(8)?),
            2 => {
                let count =
                    usize::try_from(self.number()?).map_err(|why| format!("{SHORT}: {why}"))?;
                Field::Bytes(self.bytes(count)?)
            }
            5 => Field::Four(
                self.bytes(4)?
                    .try_into()
                    .map_err(|why| format!("{SHORT}: {why}"))?,
            ),
            _ => return Err("the net's file is damaged".into()),
        };
        Ok(Some((key >> 3, field)))
    }
}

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
                    Err(SHORT.into())
                };
            }
            if took == 10 {
                return Err("a number of the net's file never ends".into());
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
        let (long, more) = self.number()?.ok_or(SHORT)?;
        match key & 7 {
            0 => Ok(Some((0, 0, took + more))),
            2 => Ok(Some((key >> 3, long, took + more))),
            _ => Err("the net's file is damaged".into()),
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
            Err(SHORT.into())
        }
    }
}

fn unread(why: &std::io::Error) -> Unspoken {
    format!("the net's file: {why}").into()
}
