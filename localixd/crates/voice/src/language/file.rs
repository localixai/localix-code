//! The file of the net that tells languages, as its makers write it: sizes, names, and tables one after another, each saying how
//! it is kept. Every length is checked against the file.

use localixd_nets::numbers::half;
use localixd_nets::packed::{Held, Lie, Packed};
use localixd_nets::wire::fours;

use super::pitches::{BINS, Pitches};
use super::{Known, Languages, Layer, Level};
use crate::net::{Damaged, Through, Weights};

/// Where the reading of the file has come to.
struct Place<'a> {
    held: &'a Held,
    at: usize,
}

const SHORT: &str = "what tells languages ends too early";

impl<'a> Place<'a> {
    fn next(&mut self, long: usize) -> Result<std::ops::Range<usize>, Damaged> {
        let end = self
            .at
            .checked_add(long)
            .filter(|end| *end <= self.held.bytes().len());
        let is = self.at..end.ok_or(SHORT)?;
        self.at = is.end;
        Ok(is)
    }

    fn bytes(&mut self, long: usize) -> Result<&'a [u8], Damaged> {
        let at = self.next(long)?;
        self.held.bytes().get(at).ok_or_else(|| SHORT.into())
    }

    fn byte(&mut self) -> Result<u8, Damaged> {
        self.bytes(1)?.first().copied().ok_or_else(|| SHORT.into())
    }

    /// A count, which is no more than `most`.
    fn count(&mut self, most: usize) -> Result<usize, Damaged> {
        let four = self.bytes(4)?.first_chunk().ok_or(SHORT)?;
        let count = usize::try_from(u32::from_le_bytes(*four)).ok();
        let count = count.filter(|count| *count <= most);
        count.ok_or_else(|| "what tells languages has a count too large".into())
    }

    /// A table of `rows` of `long`: its weights as they are kept.
    fn table(&mut self, rows: usize, long: usize) -> Result<Weights, Damaged> {
        let kind = self.byte()?;
        if [self.count(usize::MAX)?, self.count(usize::MAX)?] != [rows, long] {
            return Err("what tells languages has a table of another size".into());
        }
        let count = rows * long;
        if kind == 0 {
            let all = fours(self.bytes(count * 4)?).collect();
            return Ok(Weights::Real { all, long });
        }
        let few = self.count(count)?;
        if kind != 1 || few == 0 || !count.is_multiple_of(few) || !count.is_multiple_of(2) {
            return Err("what tells languages has a table of no known kind".into());
        }
        let (twos, _) = self.bytes(count / few * 2)?.as_chunks::<2>();
        let steps = twos.iter().map(|two| half(u16::from_le_bytes(*two)));
        let at = self.next(count / 2)?;
        // A step may be for a part of a row, or for rows that are shorter than it.
        let whole = long.is_multiple_of(few);
        let (rows, row) = if whole { (rows, long) } else { (1, count) };
        let lie = Lie {
            rows,
            long: row,
            few,
            halves: true,
        };
        let packed = Packed::new(self.held, at, lie, steps.collect());
        let packed = packed.map_err(|error| format!("what tells languages: {error}"))?;
        Ok(if whole {
            Weights::Few(packed)
        } else {
            Weights::Real {
                all: packed.all(),
                long,
            }
        })
    }

    fn numbers(&mut self, count: usize) -> Result<Vec<f32>, Damaged> {
        let table = self.table(count, 1)?;
        let rows = 0..u32::try_from(count).unwrap_or(u32::MAX);
        Ok(match table {
            Weights::Real { all, .. } => all,
            Weights::Few(_) => rows.flat_map(|row| table.row(row)).collect(),
        })
    }

    fn through(&mut self, wide: usize, long: usize, moved: bool) -> Result<Through, Damaged> {
        Ok(Through {
            weights: self.table(wide, long)?,
            shift: if moved {
                self.numbers(wide)?
            } else {
                Vec::new()
            },
        })
    }

    fn level(&mut self, wide: usize) -> Result<Level, Damaged> {
        Ok(Level([self.numbers(wide)?, self.numbers(wide)?]))
    }

    fn layer(&mut self, wide: usize, widest: usize) -> Result<Layer, Damaged> {
        let first = self.level(wide)?;
        let asks = [
            self.through(wide, wide, true)?,
            self.through(wide, wide, false)?,
            self.through(wide, wide, true)?,
        ];
        let takes = self.through(wide, wide, true)?;
        Ok(Layer {
            levels: [first, self.level(wide)?],
            asks,
            takes,
            widens: self.through(widest, wide, true)?,
            narrows: self.through(wide, widest, true)?,
        })
    }

    fn known(&mut self) -> Result<Known, Damaged> {
        let long = usize::from(self.byte()?);
        let text = std::str::from_utf8(self.bytes(long)?);
        let text = text.map_err(|error| format!("a language's name: {error}"))?;
        // Those that sound like it stand after its name.
        let (code, near) = text.split_once('\0').unwrap_or((text, ""));
        Ok(Known {
            code: code.to_owned(),
            near: near.split(',').map(str::to_owned).collect(),
        })
    }
}

impl Languages {
    /// Reads the net from its makers' file.
    pub(crate) fn read(held: &Held) -> Result<Self, Damaged> {
        let mut place = Place { held, at: 0 };
        if place.bytes(8)? != b"TLID\x01\0\0\0" {
            return Err("what tells languages is of a kind this localixd does not know".into());
        }
        let (bins, wide) = (place.count(1024)?, place.count(8192)?);
        let (heads, layers, known) = (place.count(64)?, place.count(64)?, place.count(4096)?);
        if bins != BINS || known == 0 || heads == 0 || wide < 4 || !wide.is_multiple_of(2 * heads) {
            return Err("what tells languages has sizes of no known net".into());
        }
        let widest = (0..layers).map(|_| place.count(65_536));
        let widest = widest.collect::<Result<Vec<_>, _>>()?;
        let known = (0..known).map(|_| place.known());
        let known = known.collect::<Result<Vec<_>, _>>()?;
        let filters = fours(place.bytes(BINS * Pitches::PARTS * 4)?).collect();
        let sums = [
            place.through(wide, 3 * BINS, true)?,
            place.through(wide, 3 * wide, true)?,
        ];
        let layers = widest.into_iter().map(|widest| place.layer(wide, widest));
        let layers = layers.collect::<Result<_, _>>()?;
        let level = place.level(wide)?;
        let counts = place.through(1, wide, true)?;
        let whole = place.level(wide)?;
        let tells = place.through(known.len(), wide, true)?;
        Ok(Self {
            known,
            pitches: Pitches::new(filters),
            heads,
            sums,
            layers,
            level,
            counts,
            whole,
            tells,
        })
    }
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use super::*;

    #[test]
    fn a_net_that_knows_no_language_is_refused_by_its_sizes() {
        let sizes = [BINS, 4, 1, 0, 0].map(|size| u32::try_from(size).unwrap().to_le_bytes());
        let head = [&b"TLID\x01\0\0\0"[..], &sizes.concat()].concat();
        let read = Languages::read(&Held::read(&head[..], head.len()).unwrap());
        let why = read.map(drop).unwrap_err().to_string();
        assert!(why.contains("no known net"), "{why}");
    }
}
