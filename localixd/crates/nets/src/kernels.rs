//! The two steps nearly all of the time goes to: rows by columns, and the sums along a sound.
use crate::numbers::bend;
use crate::os::{Multiplies, Native};
use ndarray::linalg::general_mat_mul;
use ndarray::{ArrayView2, ArrayViewMut2, Axis, Slice};
use rayon::prelude::*;

/// Below so many multiplications one thread is done before others have begun.
const ALONE: usize = 200_000;
/// So many places at a time are bent by a thread.
const PLACES: usize = 16;

/// `out` (`high` by `wide`) is `a` (`high` by `deep`) by `b` (`deep` by `wide`).
pub fn product(a: &[f32], b: &[f32], out: &mut [f32], (deep, wide): (usize, usize)) {
    if out.is_empty() || wide == 0 {
        return;
    }
    let high = out.len() / wide;
    let part = |a: &[f32], out: &mut [f32]| {
        let high = out.len() / wide;
        if let (Ok(a), Ok(b), Ok(mut out)) = (
            ArrayView2::from_shape((high, deep), a),
            ArrayView2::from_shape((deep, wide), b),
            ArrayViewMut2::from_shape((high, wide), out),
        ) {
            general_mat_mul(1.0, &a, &b, 0.0, &mut out);
        }
    };
    if Native::IS_ONE || high * deep * wide < ALONE {
        return part(a, out);
    }
    // Whole blocks of eight rows, as many as are worked on at once.
    let rows = high
        .div_ceil(rayon::current_num_threads())
        .next_multiple_of(8);
    out.par_chunks_mut(rows * wide)
        .zip(a.par_chunks(rows * deep))
        .for_each(|(out, a)| part(a, out));
}

/// Every place of `a` (`deep` channels each) by `weights` (`wide` rows of `deep`), a place after another, added to `keeps` of
/// what `out` was.
pub fn placed(a: &[f32], weights: &[f32], out: (&mut [f32], f32), sides: (usize, usize)) {
    placed_by::<Native>(a, weights, out, sides);
}

/// The same, multiplied by `N`.
fn placed_by<N: Multiplies>(
    a: &[f32],
    weights: &[f32],
    (out, keeps): (&mut [f32], f32),
    (deep, wide): (usize, usize),
) {
    if out.is_empty() || wide == 0 {
        return;
    }
    // Rows of no width cannot be shared out, and add nothing.
    if deep == 0 {
        for one in out {
            *one = if keeps == 0.0 { 0.0 } else { *one * keeps };
        }
        return;
    }
    let part = |a: &[f32], out: &mut [f32]| {
        let high = out.len() / wide;
        if let (Ok(a), Ok(weights), Ok(mut out)) = (
            ArrayView2::from_shape((high, deep), a),
            ArrayView2::from_shape((wide, deep), weights),
            ArrayViewMut2::from_shape((high, wide), out),
        ) {
            general_mat_mul(1.0, &a, &weights.t(), keeps, &mut out);
        }
    };
    if N::IS_ONE {
        return part(a, out);
    }
    let rows = (out.len() / wide)
        .div_ceil(rayon::current_num_threads())
        .next_multiple_of(8);
    out.par_chunks_mut(rows * wide)
        .zip(a.par_chunks(rows * deep))
        .for_each(|(out, a)| part(a, out));
}

/// Every place moved by `shift` and bent.
pub fn bent(places: &mut [f32], shift: &[f32]) {
    let few = PLACES * shift.len();
    places.par_chunks_mut(few).for_each(|places| {
        for place in places.chunks_exact_mut(shift.len()) {
            for (one, shift) in place.iter_mut().zip(shift) {
                *one = bend(*one + shift);
            }
        }
    });
}

/// Rows of `wide` turned into columns, each moved by its `shift` where there is one, onto the end of `out`.
pub fn turned(rows: &[f32], wide: usize, shift: Option<&[f32]>, out: &mut Vec<f32>) {
    let high = rows.len() / wide.max(1);
    let from = out.len();
    out.resize(from + rows.len(), 0.0);
    // Eight columns at a time: what is written stays near what was written before.
    for (block, out) in out[from..].chunks_mut(8 * high.max(1)).enumerate() {
        let first = block * 8;
        for (at, row) in rows.chunks_exact(wide).enumerate() {
            for (column, one) in out.chunks_exact_mut(high).zip(&row[first..]) {
                column[at] = *one;
            }
        }
    }
    let shifts = shift.into_iter().flatten();
    for (column, shift) in out[from..].chunks_exact_mut(high.max(1)).zip(shifts) {
        for one in column {
            *one += shift;
        }
    }
}

/// Each channel of `sound` (`long` numbers each) with its own few weights, `apart` from one another.
#[must_use]
pub fn alone(sound: &[f32], weights: &[f32], long: usize, apart: usize) -> Vec<f32> {
    let channels = sound.len() / long.max(1);
    let few = weights.len() / channels.max(1);
    let left = long - (few - 1) * apart;
    let mut out = vec![0.0; channels * left];
    out.par_chunks_mut(left)
        .with_min_len(256)
        .zip(sound.par_chunks(long).zip(weights.par_chunks(few)))
        .for_each(|(out, (sound, weights))| {
            for (at, &weight) in weights.iter().enumerate() {
                for (to, from) in out.iter_mut().zip(&sound[at * apart..]) {
                    *to += weight * from;
                }
            }
        });
    out
}

/// Every channel of `sound` with every other: each place's `few` neighbours are laid out as rows of their own, and the whole
/// is one product.
#[must_use]
pub fn all(sound: &[f32], weights: &[f32], long: usize, few: usize, apart: usize) -> Vec<f32> {
    all_within(LAID, sound, weights, (long, few, apart))
}

/// The same, where so many numbers are laid out at most.
fn all_within(
    most: usize,
    sound: &[f32],
    weights: &[f32],
    (long, few, apart): (usize, usize, usize),
) -> Vec<f32> {
    let channels = sound.len() / long.max(1);
    let left = long - (few - 1) * apart;
    let goes = weights.len() / (channels * few).max(1);
    let mut out = vec![0.0; goes * left];
    if few == 1 {
        product(weights, sound, &mut out, (channels, long));
        return out;
    }
    let most = columns(channels * few, left, most);
    for from in (0..left).step_by(most) {
        let wide = most.min(left - from);
        let mut laid = Vec::with_capacity(channels * few * wide);
        for sound in sound.chunks_exact(long) {
            for at in 0..few {
                let from = at * apart + from;
                laid.extend_from_slice(&sound[from..from + wide]);
            }
        }
        if wide == left {
            product(weights, &laid, &mut out, (channels * few, left));
            break;
        }
        let mut part = vec![0.0; goes * wide];
        product(weights, &laid, &mut part, (channels * few, wide));
        for (out, part) in out.chunks_exact_mut(left).zip(part.chunks_exact(wide)) {
            out[from..from + wide].copy_from_slice(part);
        }
    }
    out
}

/// So many numbers are laid out for a product at most (S6): more than the longest sentence asks for.
const LAID: usize = 1 << 25;

/// How many columns of `high` are laid out at once where there are `left` of them: as many as come to `most`, and one at the least.
fn columns(high: usize, left: usize, most: usize) -> usize {
    (most / high.max(1)).clamp(1, left.max(1))
}

/// Columns next to each other of a wider table: `wide` of them from `from` on, of rows of `row`.
#[derive(Debug, Clone, Copy)]
pub struct Columns<'a> {
    /// The whole table, a row after another.
    pub table: &'a [f32],
    /// How long its rows are.
    pub row: usize,
    /// The first of the columns.
    pub from: usize,
    /// How many there are.
    pub wide: usize,
}

impl<'a> Columns<'a> {
    fn view(self) -> Option<ArrayView2<'a, f32>> {
        let high = self.table.len() / self.row.max(1);
        let mut all = ArrayView2::from_shape((high, self.row), self.table).ok()?;
        let columns = self.from..self.from + self.wide;
        if columns.end > self.row {
            return None;
        }
        all.slice_axis_inplace(Axis(1), Slice::from(columns));
        Some(all)
    }
}

/// How well each row of `a` goes with each row of `b`: a row of `out` for each of `a`, with the sum of its products with each
/// of `b`.
pub fn matched(a: Columns<'_>, b: Columns<'_>, out: &mut [f32]) {
    let (Some(a), Some(b)) = (a.view(), b.view()) else {
        return;
    };
    if let Ok(mut out) = ArrayViewMut2::from_shape((a.nrows(), b.nrows()), out) {
        general_mat_mul(1.0, &a, &b.t(), 0.0, &mut out);
    }
}

/// Rows of `from` put together by the shares in each row of `shares`, into the columns of `out` that begin at `at`, whose rows
/// are `row` long.
pub fn gathered(shares: &[f32], from: Columns<'_>, out: &mut [f32], (row, at): (usize, usize)) {
    let Some(from) = from.view() else {
        return;
    };
    let high = out.len() / row.max(1);
    let shares = ArrayView2::from_shape((high, from.nrows()), shares);
    let out = ArrayViewMut2::from_shape((high, row), out);
    if let (Ok(shares), Ok(mut out)) = (shares, out)
        && at + from.ncols() <= row
    {
        out.slice_axis_inplace(Axis(1), Slice::from(at..at + from.ncols()));
        general_mat_mul(1.0, &shares, &from, 0.0, &mut out);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A sound of 262144 samples and one weight for each of half of them come to 64 GB laid out at once.
    #[test]
    fn what_is_laid_out_is_bounded_and_makes_no_difference() {
        let (few, left) = (131_072, 131_073);
        assert!(columns(few, left, LAID) * few <= LAID);
        assert_eq!(columns(7 * 512, 5_168, LAID), 5_168, "a minute at once");
        let count = |many: usize| (0..many).map(|at| crate::numbers::count(at % 17));
        let (sound, weights): (Vec<f32>, Vec<f32>) =
            (count(3 * 50).collect(), count(4 * 3 * 5).collect());
        let whole = all(&sound, &weights, 50, 5, 2);
        assert_eq!(whole.len(), 4 * 42);
        for most in [1, 15, 100, 15 * 41] {
            assert_eq!(
                all_within(most, &sound, &weights, (50, 5, 2)),
                whole,
                "{most}"
            );
        }
    }

    /// As on a system whose threads multiply each by itself, whatever this one is.
    enum Threads {}

    impl Multiplies for Threads {
        const IS_ONE: bool = false;
    }

    #[test]
    fn rows_of_no_width_are_nothing_to_compute() {
        product(&[], &[], &mut [], (0, 0));
        product(&[1.0, 2.0], &[], &mut [], (2, 0));
        placed(&[1.0, 2.0], &[], (&mut [], 0.0), (2, 0));
        no_width(placed_by::<Native>);
        no_width(placed_by::<Threads>);
    }

    type Placed = fn(&[f32], &[f32], (&mut [f32], f32), (usize, usize));

    /// Nothing is added to what there was, and where none of that is kept it is not looked at.
    fn no_width(placed: Placed) {
        let of = |was: f32, keeps: f32| {
            let mut out = [was; 20];
            placed(&[], &[], (&mut out, keeps), (0, 2));
            out.map(f32::to_bits)
        };
        assert_eq!(of(7.0, 0.0), [0; 20]);
        assert_eq!(of(f32::NAN, 0.0), [0; 20]);
        assert_eq!(of(7.0, 1.0), [7.0_f32.to_bits(); 20]);
        assert_eq!(of(7.0, 0.5), [3.5_f32.to_bits(); 20]);
        let mut out = [f32::NAN];
        placed(&[2.0], &[3.0], (&mut out, 0.0), (1, 1));
        assert_eq!(out.map(f32::to_bits), [6.0_f32.to_bits()]);
    }
}
