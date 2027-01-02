//! A few rows by weights of a byte each, as whole numbers. The rows are rounded to a byte too, which is finer than the nets
//! were taught to bear; the sums of products are the one thing a processor does sixteen of in a step, once the compiler sees
//! them as a plain loop over a whole row.

use crate::numbers::{NEAREST, more};

/// So many places of a row are summed before the sum is made a real number: so far it surely has no more than what a real
/// number tells apart.
const PART: usize = 256;

/// Rows rounded to a byte.
#[derive(Debug)]
pub(crate) struct Rounded {
    rows: Vec<i8>,
    long: usize,
    /// What one step of each row is worth.
    steps: Vec<f32>,
}

/// A whole number nearer nought than [`NEAREST`] tells apart, as a real one.
#[inline]
fn real(n: i32) -> f32 {
    f32::from_bits(NEAREST.to_bits().wrapping_add_signed(n)) - NEAREST
}

/// The sums of the products of a row of weights and each of four rows.
fn four(weights: &[u8], [a, b, c, d]: [&[i8]; 4]) -> [i32; 4] {
    let mut sums = [0; 4];
    let rows = a.iter().zip(b).zip(c.iter().zip(d));
    for (weight, ((a, b), (c, d))) in weights.iter().zip(rows) {
        let weight = i32::from(weight.cast_signed());
        sums[0] += weight * i32::from(*a);
        sums[1] += weight * i32::from(*b);
        sums[2] += weight * i32::from(*c);
        sums[3] += weight * i32::from(*d);
    }
    sums
}

/// The sum of the products of a row of weights and one.
fn one(weights: &[u8], row: &[i8]) -> i32 {
    let both = weights.iter().zip(row);
    both.map(|(weight, one)| i32::from(weight.cast_signed()) * i32::from(*one))
        .sum()
}

impl Rounded {
    /// `rows`, each `long`.
    pub(crate) fn new(rows: &[f32], long: usize) -> Self {
        let mut rounded = Vec::with_capacity(rows.len());
        let mut steps = Vec::with_capacity(rows.len() / long);
        for row in rows.chunks_exact(long) {
            let most = row
                .iter()
                .fold(f32::MIN_POSITIVE, |most, one| most.max(one.abs()));
            let by = 127.0 / most;
            // The nearest whole number is in the lowest byte.
            let round =
                |one: &f32| more(*one, by, NEAREST).to_bits().to_le_bytes()[0].cast_signed();
            rounded.extend(row.iter().map(round));
            steps.push(most / 127.0);
        }
        Self {
            rows: rounded,
            long,
            steps,
        }
    }

    /// The rows by `weights`, rows as long with one step for each, added to `keeps` of what `out` was.
    pub(crate) fn times(&self, (weights, steps): (&[u8], &[f32]), out: &mut [f32], keeps: f32) {
        let wide = steps.len();
        // Of what is not to be kept nothing is, whatever it is: nought times no number is none.
        let kept = |was: f32| if keeps.abs() > 0.0 { keeps * was } else { 0.0 };
        for (weights, (at, step)) in weights
            .chunks_exact(self.long)
            .zip(steps.iter().enumerate())
        {
            let rows = self
                .rows
                .chunks(4 * self.long)
                .zip(out.chunks_mut(4 * wide));
            for ((rows, out), row_steps) in rows.zip(self.steps.chunks(4)) {
                let sums = self.sums(weights, rows);
                for ((out, sum), row_step) in out.chunks_exact_mut(wide).zip(sums).zip(row_steps) {
                    out[at] = more(sum * step, *row_step, kept(out[at]));
                }
            }
        }
    }

    /// The sums of the products of a row of weights and each of up to four rows.
    fn sums(&self, weights: &[u8], rows: &[i8]) -> [f32; 4] {
        let mut sums = [0.0; 4];
        for (part, weights) in weights.chunks(PART).enumerate() {
            let row = |row: usize| &rows[row * self.long + part * PART..][..weights.len()];
            if rows.len() == 4 * self.long {
                let parts = four(weights, [row(0), row(1), row(2), row(3)]);
                for (sum, part) in sums.iter_mut().zip(parts) {
                    *sum += real(part);
                }
            } else {
                for (at, sum) in sums.iter_mut().enumerate().take(rows.len() / self.long) {
                    *sum += real(one(weights, row(at)));
                }
            }
        }
        sums
    }
}
