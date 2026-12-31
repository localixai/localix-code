//! The small parts both nets are made of. A sound inside a net is rows, one for each moment, each as wide as the net is there.

use localixd_nets::kernels::{placed, product};
use localixd_nets::numbers::{count, exp, more, rounded};
use localixd_nets::packed::Packed;

use super::file::{Damaged, File};

/// Rows of weights.
#[derive(Debug, Clone)]
pub(crate) enum Weights {
    /// In the few bits of the file.
    Few(Packed),
    /// As real numbers, rows of `long`.
    Real {
        /// All of them, a row after another.
        all: Vec<f32>,
        /// How long a row is.
        long: usize,
    },
}

impl Weights {
    /// How many rows there are.
    pub(super) fn rows(&self) -> usize {
        match self {
            Self::Few(packed) => packed.lie().rows,
            Self::Real { all, long } => all.len() / long,
        }
    }

    /// How long a row is.
    pub(crate) fn long(&self) -> usize {
        match self {
            Self::Few(packed) => packed.lie().long,
            Self::Real { long, .. } => *long,
        }
    }

    /// The row `at` as real numbers; one there is none of is all nought.
    pub(crate) fn row(&self, at: u32) -> Vec<f32> {
        let at = usize::try_from(at).unwrap_or(usize::MAX);
        let mut row = vec![0.0; self.long()];
        match self {
            Self::Few(packed) if at < packed.lie().rows => packed.real(at..at + 1, &mut row),
            Self::Real { all, long } => {
                if let Some(is) = all.chunks_exact(*long).nth(at) {
                    row.copy_from_slice(is);
                }
            }
            Self::Few(_) => {}
        }
        row
    }

    /// The rows `rows` alone, in that order.
    fn chosen(&self, rows: &[u32]) -> Result<Self, Damaged> {
        let places = rows.iter().map(|row| usize::try_from(*row));
        let places: Vec<usize> = places.collect::<Result<_, _>>().unwrap_or_default();
        if places.len() < rows.len() || places.iter().any(|row| *row >= self.rows()) {
            return Err("a piece past the end of its table".into());
        }
        if let Self::Few(packed) = self
            && let Some(chosen) = packed.chosen(&places)
        {
            return Ok(Self::Few(chosen));
        }
        let long = self.long();
        let all = rows.iter().flat_map(|row| self.row(*row)).collect();
        Ok(Self::Real { all, long })
    }

    /// `rows` by them the other way, added to `out`.
    pub(super) fn back(&self, rows: &[f32], out: &mut [f32]) {
        match self {
            Self::Few(packed) => packed.back(rows, out),
            Self::Real { all, long } => {
                let mut more = vec![0.0; out.len()];
                product(rows, all, &mut more, (all.len() / long, *long));
                added(out, &more);
            }
        }
    }

    /// `rows` by them, added to `keeps` of what `out` was.
    pub(super) fn times(&self, rows: &[f32], out: &mut [f32], keeps: f32) {
        match self {
            Self::Few(packed) => packed.times(rows, out, keeps),
            Self::Real { all, long } => placed(rows, all, (out, keeps), (*long, all.len() / long)),
        }
    }
}

/// Every row taken through weights to another width, and moved.
#[derive(Debug, Clone)]
pub(crate) struct Through {
    pub(crate) weights: Weights,
    /// None at all, or a number for each place of what comes out.
    pub(crate) shift: Vec<f32>,
}

impl Through {
    /// How wide a row comes out.
    pub(crate) fn wide(&self) -> usize {
        self.weights.rows()
    }

    /// How long a row goes in.
    pub(crate) fn long(&self) -> usize {
        self.weights.long()
    }

    /// One that gives the places `rows` alone, in that order.
    pub(crate) fn chosen(&self, rows: &[u32]) -> Result<Self, Damaged> {
        let shift = |row: &u32| self.shift.get(usize::try_from(*row).ok()?).copied();
        Ok(Self {
            weights: self.weights.chosen(rows)?,
            shift: rows.iter().filter_map(shift).collect(),
        })
    }

    /// `rows` taken through; `high` of them.
    pub(crate) fn of(&self, rows: &[f32], high: usize) -> Vec<f32> {
        let mut out = vec![0.0; high * self.wide()];
        self.weights.times(rows, &mut out, 0.0);
        self.moved(&mut out);
        out
    }

    /// `rows` taken through and added to `to`.
    pub(crate) fn add(&self, rows: &[f32], to: &mut [f32]) {
        self.weights.times(rows, to, 1.0);
        self.moved(to);
    }

    fn moved(&self, out: &mut [f32]) {
        if !self.shift.is_empty() {
            for row in out.chunks_exact_mut(self.shift.len()) {
                added(row, &self.shift);
            }
        }
    }
}

/// `to` with `by` added, number by number.
pub(super) fn added(to: &mut [f32], by: &[f32]) {
    for (to, by) in to.iter_mut().zip(by) {
        *to += by;
    }
}

/// `to` is brought back toward what it `was`, each place by its own share: none of it at nought, all that is new at one.
pub(super) fn mixed(to: &mut [f32], was: &[f32], shares: &[f32]) {
    let rows = to.chunks_exact_mut(shares.len());
    for (to, was) in rows.zip(was.chunks_exact(shares.len())) {
        for ((to, was), share) in to.iter_mut().zip(was).zip(shares) {
            *to = was + (*to - was) * share;
        }
    }
}

/// The bend of the wide places: soft on both sides, its corner at `corner`, and nought at nought.
pub(super) fn swoosh(all: &mut [f32], corner: f32, down: f32) {
    for one in all {
        *one = rounded(*one - corner) - 0.08 * *one - down;
    }
}

/// The bend whose corner is far: what widens a row and narrows it again.
pub(super) fn far(all: &mut [f32]) {
    swoosh(all, 4.0, 0.035);
}

/// The bend whose corner is near: what follows a sum along the sound.
pub(super) fn near(all: &mut [f32]) {
    swoosh(all, 1.0, 0.313_261_7);
}

/// Brings every row to one loudness, measured from a middle of its own.
#[derive(Debug, Clone)]
pub(super) struct Level {
    middle: Vec<f32>,
    loud: f32,
}

impl Level {
    pub(super) fn read(file: &File, name: &str, wide: usize) -> Result<Self, Damaged> {
        let loud = file.numbers(&format!("{name}.log_scale"), 1)?;
        Ok(Self {
            middle: file.numbers(&format!("{name}.bias"), wide)?,
            loud: exp(loud[0]),
        })
    }

    pub(super) fn of(&self, rows: &mut [f32]) {
        let wide = count(self.middle.len());
        for row in rows.chunks_exact_mut(self.middle.len()) {
            let (eights, rest) = row.as_chunks::<8>();
            let (middles, last) = self.middle.as_chunks::<8>();
            let mut sums = [0.0_f32; 8];
            for (eight, middle) in eights.iter().zip(middles) {
                for ((sum, one), middle) in sums.iter_mut().zip(eight).zip(middle) {
                    *sum += (one - middle) * (one - middle);
                }
            }
            let rest = rest
                .iter()
                .zip(last)
                .map(|(one, middle)| (one - middle) * (one - middle));
            let square = (sums.iter().sum::<f32>() + rest.sum::<f32>()) / wide;
            let by = self.loud / square.max(f32::MIN_POSITIVE).sqrt();
            for one in row {
                *one *= by;
            }
        }
    }
}

/// `by.len()` rows after one another as one, each by its share; the last row stands in for those past the end.
pub(super) fn fewer(rows: &[f32], wide: usize, by: &[f32]) -> Vec<f32> {
    let high = rows.len() / wide;
    let mut out = vec![0.0; high.div_ceil(by.len()) * wide];
    for (at, out) in out.chunks_exact_mut(wide).enumerate() {
        for (next, share) in by.iter().enumerate() {
            let from = (at * by.len() + next).min(high - 1) * wide;
            for (to, one) in out.iter_mut().zip(&rows[from..from + wide]) {
                *to = more(*share, *one, *to);
            }
        }
    }
    out
}

/// Rows of another width: cut, or filled up with noughts.
pub(super) fn widened(rows: Vec<f32>, wide: usize, to: usize) -> Vec<f32> {
    if wide == to {
        return rows;
    }
    let mut out = vec![0.0; rows.len() / wide * to];
    let both = wide.min(to);
    for (out, row) in out.chunks_exact_mut(to).zip(rows.chunks_exact(wide)) {
        out[..both].copy_from_slice(&row[..both]);
    }
    out
}

/// The sides of a table turned over: rows of `long` become columns.
pub(super) fn turned(table: &[f32], long: usize) -> Vec<f32> {
    let rows = table.len() / long;
    let mut out = vec![0.0; table.len()];
    for (at, row) in table.chunks_exact(long).enumerate() {
        for (place, one) in row.iter().enumerate() {
            out[place * rows + at] = *one;
        }
    }
    out
}

/// `out` begins as `shift` and has each of `taps` added: a row of weights by a row of the sound, place by place. The places
/// are worked on in blocks that stay in the processor's own registers over all the taps.
pub(super) fn tapped<'a>(
    out: &mut [f32],
    shift: &[f32],
    taps: impl Iterator<Item = (&'a [f32], &'a [f32])> + Clone,
) {
    /// So many places at a time.
    const FEW: usize = 32;
    let (blocks, rest) = out.as_chunks_mut::<FEW>();
    let whole = blocks.len() * FEW;
    for (at, block) in blocks.iter_mut().enumerate() {
        let from = at * FEW;
        let cut = |row: &'a [f32]| row.get(from..).and_then(|row| row.first_chunk::<FEW>());
        let mut sums = *cut_or(shift, from);
        for (weights, sound) in taps.clone() {
            let (Some(weights), Some(sound)) = (cut(weights), cut(sound)) else {
                continue;
            };
            for ((sum, weight), one) in sums.iter_mut().zip(weights).zip(sound) {
                *sum = more(*weight, *one, *sum);
            }
        }
        *block = sums;
    }
    rest.copy_from_slice(&shift[whole..]);
    for (weights, sound) in taps {
        for ((to, weight), one) in rest.iter_mut().zip(&weights[whole..]).zip(&sound[whole..]) {
            *to = more(*weight, *one, *to);
        }
    }
}

/// A block of `row` that begins at `from`; noughts where it has none.
fn cut_or<const N: usize>(row: &[f32], from: usize) -> &[f32; N] {
    let block = row.get(from..).and_then(|row| row.first_chunk::<N>());
    block.unwrap_or(&[0.0; N])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn taps_add_up_in_blocks_as_one_by_one() {
        let row = |by: u8| -> Vec<f32> { (0..75_u8).map(|at| f32::from(at % by) - 3.0).collect() };
        let (shift, a, b, c, d) = (row(5), row(7), row(11), row(13), row(17));
        let mut out = vec![0.0; 75];
        tapped(
            &mut out,
            &shift,
            [(&a[..], &b[..]), (&c[..], &d[..])].into_iter(),
        );
        for (at, is) in out.iter().enumerate() {
            let wanted = shift[at] + a[at] * b[at] + c[at] * d[at];
            assert!((is - wanted).abs() < 1e-4);
        }
    }

    #[test]
    fn rows_are_made_fewer_with_the_last_for_those_past_the_end() {
        let rows = [1.0, 10.0, 2.0, 20.0, 3.0, 30.0];
        assert_eq!(fewer(&rows, 2, &[0.5, 0.5]), [1.5, 15.0, 3.0, 30.0]);
        assert_eq!(
            widened(rows.to_vec(), 2, 3)[..6],
            [1.0, 10.0, 0.0, 2.0, 20.0, 0.0]
        );
        assert_eq!(widened(rows.to_vec(), 2, 1), [1.0, 2.0, 3.0]);
        assert_eq!(turned(&rows, 2), [1.0, 2.0, 3.0, 10.0, 20.0, 30.0]);
    }

    #[test]
    fn a_row_already_all_nought_stays_so() {
        let level = Level {
            middle: vec![0.0; 9],
            loud: 2.0,
        };
        let mut row = vec![0.0; 9];
        level.of(&mut row);
        assert_eq!(row, vec![0.0; 9]);
        let mut row = vec![3.0; 9];
        level.of(&mut row);
        assert!(row.iter().all(|one| (one - 2.0).abs() < 1e-6));
    }
}
