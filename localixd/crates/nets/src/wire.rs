//! The bytes a net's file is written in where its makers took the common format (protocol buffers): fields, each with its number,
//! one inside another. What the fields mean is known to who reads the file.

/// Why a piece of a file cannot be read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Torn {
    /// It ends before it is whole.
    #[error("the net's file ends too early")]
    Short,
    /// A number in it goes on for longer than any does.
    #[error("a number of the net's file never ends")]
    Endless,
    /// A field of no kind there is.
    #[error("the net's file is damaged")]
    Unknown,
}

/// What a field holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Field<'a> {
    /// A whole number.
    Number(u64),
    /// Bytes: a text, numbers one after another, or fields of its own.
    Bytes(&'a [u8]),
    /// A number of four bytes.
    Four([u8; 4]),
}

/// The fields of a piece, those that are left.
#[derive(Debug, Clone, Copy)]
pub struct Fields<'a>(pub &'a [u8]);

impl<'a> Fields<'a> {
    /// A whole number, which says itself where it ends.
    ///
    /// # Errors
    /// When the piece ends first, or the number never does.
    pub fn number(&mut self) -> Result<u64, Torn> {
        let mut out = 0;
        for at in 0..10 {
            let (&byte, rest) = self.0.split_first().ok_or(Torn::Short)?;
            self.0 = rest;
            out |= u64::from(byte & 127) << (7 * at);
            if byte < 128 {
                return Ok(out);
            }
        }
        Err(Torn::Endless)
    }

    fn bytes(&mut self, count: usize) -> Result<&'a [u8], Torn> {
        let (now, rest) = self.0.split_at_checked(count).ok_or(Torn::Short)?;
        self.0 = rest;
        Ok(now)
    }

    /// The next field and its number; none, there are no more.
    ///
    /// # Errors
    /// When it is not whole, or of no kind there is.
    pub fn field(&mut self) -> Result<Option<(u64, Field<'a>)>, Torn> {
        if self.0.is_empty() {
            return Ok(None);
        }
        let key = self.number()?;
        let field = match key & 7 {
            0 => Field::Number(self.number()?),
            1 => Field::Bytes(self.bytes(8)?),
            2 => {
                let count = usize::try_from(self.number()?).unwrap_or(usize::MAX);
                Field::Bytes(self.bytes(count)?)
            }
            5 => Field::Four(*self.bytes(4)?.first_chunk().ok_or(Torn::Short)?),
            _ => return Err(Torn::Unknown),
        };
        Ok(Some((key >> 3, field)))
    }
}

/// Numbers of four bytes, one after another.
pub fn fours(bytes: &[u8]) -> impl Iterator<Item = f32> {
    let (fours, _) = bytes.as_chunks::<4>();
    fours.iter().map(|four| f32::from_le_bytes(*four))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_piece_gives_its_fields_and_a_torn_one_says_how() {
        let piece = [
            0x08, 0x96, 0x01, 0x12, 2, b'a', b'b', 0x1d, 0, 0, 0x80, 0x3f,
        ];
        let mut fields = Fields(&piece);
        assert_eq!(fields.field(), Ok(Some((1, Field::Number(150)))));
        assert_eq!(fields.field(), Ok(Some((2, Field::Bytes(b"ab")))));
        assert_eq!(
            fields.field(),
            Ok(Some((3, Field::Four([0, 0, 0x80, 0x3f]))))
        );
        assert_eq!(fields.field(), Ok(None));
        assert_eq!(Fields(&piece[3..6]).field(), Err(Torn::Short));
        assert_eq!(Fields(&[0x80; 11]).field(), Err(Torn::Endless));
        assert_eq!(Fields(&[0x0b, 0]).field(), Err(Torn::Unknown));
        assert_eq!(fours(&piece[8..]).collect::<Vec<_>>(), [1.0]);
    }
}
