//! The bytes of a pack read one after another, none of them past the end.

use std::ops::Range;

use localixd_nets::packed::Lie;

use super::{Damaged, Kept, Table};

/// Where the reading of a file has come to.
pub(super) struct Place<'a> {
    pub(super) all: &'a [u8],
    pub(super) at: usize,
}

impl Place<'_> {
    fn next(&mut self, long: usize) -> Result<Range<usize>, Damaged> {
        let end = self
            .at
            .checked_add(long)
            .filter(|end| *end <= self.all.len());
        let end = end.ok_or("it ends too early")?;
        let is = self.at..end;
        self.at = end;
        Ok(is)
    }

    pub(super) fn bytes<const N: usize>(&mut self) -> Result<[u8; N], Damaged> {
        let at = self.next(N)?;
        let bytes = self.all.get(at).and_then(|is| is.try_into().ok());
        bytes.ok_or_else(|| "it ends too early".into())
    }

    pub(super) fn count(&mut self) -> Result<usize, Damaged> {
        let count = u32::from_le_bytes(self.bytes()?);
        usize::try_from(count).map_err(|error| error.to_string().into())
    }

    pub(super) fn text(&mut self) -> Result<String, Damaged> {
        let long = usize::from(u16::from_le_bytes(self.bytes()?));
        let at = self.next(long)?;
        let text = self.all.get(at).and_then(|is| std::str::from_utf8(is).ok());
        Ok(text.ok_or("a name that is no text")?.to_owned())
    }

    /// Tables begin at a whole four bytes.
    fn even(&mut self) -> Result<(), Damaged> {
        self.next(self.at.next_multiple_of(4) - self.at).map(drop)
    }

    pub(super) fn table(&mut self) -> Result<Table, Damaged> {
        let [few, sides] = self.bytes()?;
        let sides = (0..sides).map(|_| self.count());
        let sides = sides.collect::<Result<Vec<_>, _>>()?;
        let many = |all: &[usize]| {
            all.iter()
                .try_fold(1_usize, |sum, side| sum.checked_mul(*side))
        };
        let too_large = || Damaged::from("a table too large");
        if few == 0 {
            self.even()?;
            let long = many(&sides).and_then(|count| count.checked_mul(4));
            let kept = Kept::Real(self.next(long.ok_or_else(too_large)?)?);
            return Ok(Table { sides, kept });
        }
        let [bits] = self.bytes()?;
        let few = self.count()?;
        let [short] = self.bytes()?;
        self.even()?;
        let (&rows, rest) = sides.split_first().ok_or("a table with no sides")?;
        let long = many(rest).ok_or_else(too_large)?;
        if few == 0 || long == 0 || !matches!(bits, 4 | 8) {
            return Err("a table of no known kind".into());
        }
        let halves = bits == 4;
        let lie = Lie {
            rows,
            long,
            few,
            halves,
        };
        let padded = long.div_ceil(few).checked_mul(few);
        let count = padded.and_then(|padded| padded.checked_mul(rows));
        let count = count.ok_or_else(too_large)?;
        let at = self.next(if halves { count.div_ceil(2) } else { count })?;
        self.even()?;
        let short = short == 1;
        let steps = self.next((count / few) * if short { 2 } else { 4 })?;
        let kept = Kept::Few {
            lie,
            at,
            steps,
            short,
        };
        Ok(Table { sides, kept })
    }
}
