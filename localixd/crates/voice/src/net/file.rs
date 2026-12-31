//! A pack of languages as its makers write it (`.tzf`): settings and texts by name, tables of weights by name, and the pieces
//! words are spelled from. Every length in it is checked against the file, for it came over the network: a damaged one is an
//! error here and never a wrong place in memory (S6).

use std::collections::BTreeMap;
use std::ops::{Range, RangeInclusive};
use std::path::Path;

use localixd_nets::numbers::half;
use localixd_nets::packed::{Held, Lie, Packed};

use super::parts::{Through, Weights};

mod place;

use place::Place;

/// Why a pack cannot be read. It names a table or a setting of the file.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("a damaged pack: {0}")]
pub(crate) struct Damaged(String);

impl From<String> for Damaged {
    fn from(what: String) -> Self {
        Self(what)
    }
}

impl From<&str> for Damaged {
    fn from(what: &str) -> Self {
        Self(what.to_owned())
    }
}

/// How a table is kept.
#[derive(Debug, Clone)]
enum Kept {
    /// Real numbers of four bytes.
    Real(Range<usize>),
    /// Whole numbers of a few bits and what a step of them is worth, in two bytes or in four.
    Few {
        lie: Lie,
        at: Range<usize>,
        steps: Range<usize>,
        short: bool,
    },
}

/// A table and its sides.
#[derive(Debug, Clone)]
struct Table {
    sides: Vec<usize>,
    kept: Kept,
}

/// A pack that is read, its weights still in the few bits they came in.
#[derive(Debug)]
pub(crate) struct File {
    held: Held,
    settings: BTreeMap<String, i32>,
    texts: BTreeMap<String, String>,
    tables: BTreeMap<String, Table>,
    /// What words are spelled from, each by its number.
    pub(crate) pieces: Vec<String>,
}

impl File {
    /// Reads the pack at `path`.
    pub(crate) fn open(path: &Path) -> Result<Self, Damaged> {
        let file = std::fs::File::open(path).map_err(|error| error.to_string())?;
        let long = file.metadata().map_err(|error| error.to_string())?.len();
        let long = usize::try_from(long).map_err(|error| error.to_string())?;
        let held = Held::read(file, long).map_err(|error| error.to_string())?;
        Self::read(held)
    }

    /// Reads a pack that is in memory.
    pub(crate) fn read(held: Held) -> Result<Self, Damaged> {
        let mut place = Place {
            all: held.bytes(),
            at: 0,
        };
        // Each later kind adds settings an older reader would pass over; all that are known are read below or by who asks.
        if !matches!(
            &place.bytes()?,
            b"TZF3" | b"TZF4" | b"TZF5" | b"TZF6" | b"TZF7"
        ) {
            return Err("a kind this localixd does not know".into());
        }
        let mut settings = BTreeMap::new();
        for _ in 0..place.count()? {
            settings.insert(place.text()?, i32::from_le_bytes(place.bytes()?));
        }
        let mut texts = BTreeMap::new();
        for _ in 0..place.count()? {
            texts.insert(place.text()?, place.text()?);
        }
        let mut tables = BTreeMap::new();
        for _ in 0..place.count()? {
            tables.insert(place.text()?, place.table()?);
        }
        let count = place.count()?;
        let pieces = (0..count).map(|_| place.text());
        let pieces = pieces.collect::<Result<_, _>>()?;
        Ok(Self {
            held,
            settings,
            texts,
            tables,
            pieces,
        })
    }

    /// The setting `name`, which is one of `within`.
    pub(crate) fn setting(
        &self,
        name: &str,
        within: RangeInclusive<usize>,
    ) -> Result<usize, Damaged> {
        let is = self
            .settings
            .get(name)
            .and_then(|is| usize::try_from(*is).ok());
        let is = is.filter(|is| within.contains(is));
        is.ok_or_else(|| format!("its setting {name}").into())
    }

    /// The setting `name` of a file that may not have it.
    pub(crate) fn maybe(&self, name: &str) -> Option<i32> {
        self.settings.get(name).copied()
    }

    /// The text `name`, where there is one.
    pub(crate) fn text(&self, name: &str) -> Option<&str> {
        self.texts.get(name).map(String::as_str)
    }

    /// Whether there is a table `name`.
    pub(crate) fn has(&self, name: &str) -> bool {
        self.tables.contains_key(name)
    }

    fn table(&self, name: &str) -> Result<&Table, Damaged> {
        let table = self.tables.get(name);
        table.ok_or_else(|| format!("its table {name} is missing").into())
    }

    /// The first `count` rows of `long` numbers of the table `name`, which may have room for more.
    pub(crate) fn first(&self, name: &str, count: usize, long: usize) -> Result<Vec<f32>, Damaged> {
        let all = self.table(name)?.sides.iter().product();
        let mut rows = self.numbers(name, all)?;
        if all < count * long {
            return Err(
                format!("its table {name} has {all} numbers, not {count} of {long}").into(),
            );
        }
        rows.truncate(count * long);
        Ok(rows)
    }

    fn reals(&self, at: &Range<usize>) -> Vec<f32> {
        let (fours, _) = self.held.bytes()[at.clone()].as_chunks::<4>();
        fours.iter().map(|four| f32::from_le_bytes(*four)).collect()
    }

    fn packed(&self, name: &str, kept: &Kept) -> Result<Option<Packed>, Damaged> {
        let Kept::Few {
            lie,
            at,
            steps,
            short,
        } = kept
        else {
            return Ok(None);
        };
        let steps = if *short {
            let (twos, _) = self.held.bytes()[steps.clone()].as_chunks::<2>();
            twos.iter()
                .map(|two| half(u16::from_le_bytes(*two)))
                .collect()
        } else {
            self.reals(steps)
        };
        let packed = Packed::new(&self.held, at.clone(), *lie, steps);
        packed
            .map(Some)
            .map_err(|error| format!("its table {name}: {error}").into())
    }

    /// The table `name` as `count` real numbers.
    pub(crate) fn numbers(&self, name: &str, count: usize) -> Result<Vec<f32>, Damaged> {
        let kept = &self.table(name)?.kept;
        let all = match self.packed(name, kept)? {
            Some(packed) => packed.all(),
            None => match kept {
                Kept::Real(at) => self.reals(at),
                Kept::Few { .. } => Vec::new(),
            },
        };
        if all.len() != count {
            return Err(format!("its table {name} has {} numbers, not {count}", all.len()).into());
        }
        Ok(all)
    }

    /// How long a row of the table `name` is.
    pub(crate) fn long(&self, name: &str) -> Result<usize, Damaged> {
        let sides = &self.table(name)?.sides;
        Ok(sides.iter().skip(1).product())
    }

    /// The table `name` as rows of `long` weights each.
    pub(crate) fn weights(&self, name: &str, long: usize) -> Result<Weights, Damaged> {
        let Table { sides, kept } = self.table(name)?;
        let rows = sides.first().copied().unwrap_or(0);
        if rows == 0 || long == 0 || sides[1..].iter().product::<usize>() != long {
            return Err(format!("its table {name} is {sides:?}, not rows of {long}").into());
        }
        Ok(match self.packed(name, kept)? {
            Some(packed) => Weights::Few(packed),
            None => Weights::Real {
                all: self.numbers(name, rows * long)?,
                long,
            },
        })
    }

    /// What takes rows of `long` through the table `name.weight`, and moves them by `name.bias` where there is one.
    pub(crate) fn through(&self, name: &str, long: usize) -> Result<Through, Damaged> {
        let weights = self.weights(&format!("{name}.weight"), long)?;
        let shift = format!("{name}.bias");
        let shift = if self.has(&shift) {
            self.numbers(&shift, weights.rows())?
        } else {
            Vec::new()
        };
        Ok(Through { weights, shift })
    }

    /// What takes rows of `long` through the table `name` itself.
    pub(crate) fn table_through(&self, name: &str, long: usize) -> Result<Through, Damaged> {
        Ok(Through {
            weights: self.weights(name, long)?,
            shift: Vec::new(),
        })
    }
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
pub(super) mod tests {
    use super::*;

    fn text(of: &str) -> Vec<u8> {
        let long = u16::try_from(of.len()).unwrap();
        [&long.to_le_bytes()[..], of.as_bytes()].concat()
    }

    /// A pack of one setting, one text, one table of each kind and one piece.
    fn small() -> Vec<u8> {
        let count = |n: u32| n.to_le_bytes().to_vec();
        let mut all = [b"TZF3".to_vec(), count(1), text("chunk"), count(16)].concat();
        all.extend([count(1), text("lang.0"), text("en"), count(2)].concat());
        all.extend([text("real"), vec![0, 1], count(2)].concat());
        all.resize(all.len().next_multiple_of(4), 0);
        all.extend([1.5_f32.to_le_bytes(), (-2.0_f32).to_le_bytes()].concat());
        all.extend(
            [
                text("few"),
                vec![1, 2],
                count(1),
                count(3),
                vec![4],
                count(4),
                vec![0],
            ]
            .concat(),
        );
        all.resize(all.len().next_multiple_of(4), 0);
        all.extend([0x90, 0x8f]);
        all.resize(all.len().next_multiple_of(4), 0);
        all.extend(0.5_f32.to_le_bytes());
        all.extend([count(1), text("▁a")].concat());
        all
    }

    /// A pack of these settings and of tables of these sides, every number of them a half.
    pub(crate) fn made(settings: &[(&str, i32)], tables: &[(&str, Vec<u32>)]) -> File {
        let count = |n: usize| u32::try_from(n).unwrap().to_le_bytes();
        let mut all = [&b"TZF3"[..], &count(settings.len())].concat();
        for (name, is) in settings {
            all.extend([text(name), is.to_le_bytes().to_vec()].concat());
        }
        all.extend([count(0), count(tables.len())].concat());
        for (name, sides) in tables {
            all.extend([text(name), vec![0, u8::try_from(sides.len()).unwrap()]].concat());
            all.extend(sides.iter().flat_map(|side| side.to_le_bytes()));
            all.resize(all.len().next_multiple_of(4), 0);
            let many: u32 = sides.iter().product();
            all.extend((0..many).flat_map(|_| 0.5_f32.to_le_bytes()));
        }
        all.extend(count(0));
        read(&all).unwrap()
    }

    fn read(all: &[u8]) -> Result<File, Damaged> {
        let held = Held::read(all, all.len()).map_err(|error| error.to_string())?;
        File::read(held)
    }

    #[test]
    fn a_pack_gives_what_it_holds() {
        let file = read(&small()).unwrap();
        assert_eq!(file.setting("chunk", 1..=32), Ok(16));
        assert!(file.setting("chunk", 1..=8).is_err());
        assert_eq!(file.text("lang.0"), Some("en"));
        assert_eq!(file.numbers("real", 2), Ok(vec![1.5, -2.0]));
        assert_eq!(file.numbers("few", 3), Ok(vec![-4.0, 0.5, 3.5]));
        assert!(file.numbers("few", 4).is_err() && file.numbers("none", 1).is_err());
        assert_eq!(file.pieces, ["▁a"]);
    }

    #[test]
    fn a_pack_cut_anywhere_is_an_error() {
        let whole = small();
        for long in 0..whole.len() {
            assert!(read(&whole[..long]).is_err(), "cut at {long}");
        }
    }
}
