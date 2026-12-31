//! Weights that stay in the four or eight bits their file has them in: a net of sixty million of them is forty megabytes so,
//! and two hundred and seventy as real numbers. A few rows at a time are made real just before they are multiplied, in memory
//! that is used again for the next few, which takes less time than bringing the real ones from far memory would.

use std::ops::Range;

use ndarray::linalg::general_mat_mul;
use ndarray::{ArrayView2, ArrayViewMut2, Axis};
use rayon::prelude::*;

use crate::dots::Rounded;
use crate::os::{Multiplies as _, Native};

mod held;

pub use held::{Held, Lie, Unlike};

/// So many rows are made real at a time: they stay in the memory nearest the processor.
const ROWS: usize = 128;
/// So few rows are not worth making the weights real for, where a row of them has one step: they are multiplied as whole
/// numbers.
const FEW: usize = 8;

/// Rows of weights in a few bits each.
#[derive(Debug, Clone)]
pub struct Packed {
    held: Held,
    at: Range<usize>,
    lie: Lie,
    /// What one step of a weight is worth, for each few of each row.
    steps: Vec<f32>,
}

impl Packed {
    /// Those at `at` of `held`, whose steps are `steps`.
    ///
    /// # Errors
    /// When there are not as many as `lie` says.
    pub fn new(held: &Held, at: Range<usize>, lie: Lie, steps: Vec<f32>) -> Result<Self, Unlike> {
        let whole = lie.few > 0 && lie.long > 0 && (!lie.halves || lie.few.is_multiple_of(2));
        let count = whole.then(|| lie.rows.checked_mul(lie.padded())).flatten();
        let count = count.ok_or(Unlike)?;
        let bytes = if lie.halves { count / 2 } else { count };
        let here = held.bytes().get(at.clone()).map(<[u8]>::len);
        if here != Some(bytes) || steps.len() != count / lie.few {
            return Err(Unlike);
        }
        let held = held.clone();
        Ok(Self {
            held,
            at,
            lie,
            steps,
        })
    }

    /// How they lie.
    #[must_use]
    pub const fn lie(&self) -> Lie {
        self.lie
    }

    /// The rows `rows` alone, in that order, in memory of their own; none, where one of them is past the end or a weight is
    /// half a byte.
    #[must_use]
    pub fn chosen(&self, rows: &[usize]) -> Option<Self> {
        let (bytes, each) = (self.lie.padded(), self.lie.padded() / self.lie.few);
        if self.lie.halves {
            return None;
        }
        let all = self.held.bytes().get(self.at.clone())?;
        let mut raw = Vec::with_capacity(rows.len() * bytes);
        let mut steps = Vec::with_capacity(rows.len() * each);
        for row in rows {
            raw.extend_from_slice(all.get(row * bytes..(row + 1) * bytes)?);
            steps.extend_from_slice(self.steps.get(row * each..(row + 1) * each)?);
        }
        let lie = Lie {
            rows: rows.len(),
            ..self.lie
        };
        let held = Held::read(&raw[..], raw.len()).ok()?;
        Self::new(&held, 0..raw.len(), lie, steps).ok()
    }

    /// The rows `rows` as real numbers, one after another, into `out`.
    pub fn real(&self, rows: Range<usize>, out: &mut [f32]) {
        let Lie {
            long, few, halves, ..
        } = self.lie;
        let padded = self.lie.padded();
        let bytes = if halves { padded / 2 } else { padded };
        let all = self.held.bytes().get(self.at.clone()).unwrap_or_default();
        let raw = all.get(rows.start * bytes..rows.end * bytes);
        let steps = self
            .steps
            .get(rows.start * (padded / few)..rows.end * (padded / few));
        let (Some(raw), Some(steps)) = (raw, steps) else {
            return;
        };
        let raw = raw
            .chunks_exact(bytes)
            .zip(steps.chunks_exact(padded / few));
        for ((raw, steps), out) in raw.zip(out.chunks_exact_mut(long)) {
            let raw = raw.chunks_exact(bytes / steps.len());
            for ((raw, step), out) in raw.zip(steps).zip(out.chunks_mut(few)) {
                if halves {
                    of_halves(raw, *step, out);
                } else {
                    for (to, one) in out.iter_mut().zip(raw) {
                        *to = f32::from(one.cast_signed()) * step;
                    }
                }
            }
        }
    }

    /// All of them as real numbers.
    #[must_use]
    pub fn all(&self) -> Vec<f32> {
        let mut all = vec![0.0; self.lie.rows * self.lie.long];
        self.real(0..self.lie.rows, &mut all);
        all
    }

    /// `rows` (each as long as one of ours) by them, added to `keeps` of what `out` was: a row of `out` has one number for each
    /// of ours.
    pub fn times(&self, rows: &[f32], out: &mut [f32], keeps: f32) {
        let Lie {
            rows: wide,
            long,
            few,
            halves,
        } = self.lie;
        let high = rows.len() / long;
        if !halves && few == long && high <= FEW {
            let all = self.held.bytes().get(self.at.clone()).unwrap_or_default();
            return Rounded::new(rows, long).times((all, &self.steps), out, keeps);
        }
        let (Ok(rows), Ok(mut out)) = (
            ArrayView2::from_shape((high, long), rows),
            ArrayViewMut2::from_shape((high, wide), out),
        ) else {
            return;
        };
        let part = |room: &mut Vec<f32>, (at, mut out): (usize, ArrayViewMut2<'_, f32>)| {
            let few = out.ncols();
            room.resize(few * long, 0.0);
            self.real(at * ROWS..at * ROWS + few, room);
            if let Ok(weights) = ArrayView2::from_shape((few, long), &room[..]) {
                general_mat_mul(1.0, &rows, &weights.t(), keeps, &mut out);
            }
        };
        let parts = out.axis_chunks_iter_mut(Axis(1), ROWS).enumerate();
        if Native::IS_ONE {
            let mut room = Vec::new();
            parts.for_each(|it| part(&mut room, it));
        } else {
            let parts: Vec<_> = parts.collect();
            parts.into_par_iter().for_each_init(Vec::new, part);
        }
    }

    /// `rows` (each as long as there are of ours) by them the other way, added to `out`: a row of `out` is as long as one of
    /// ours.
    pub fn back(&self, rows: &[f32], out: &mut [f32]) {
        let Lie {
            rows: wide, long, ..
        } = self.lie;
        let high = rows.len() / wide;
        let (Ok(rows), Ok(mut out)) = (
            ArrayView2::from_shape((high, wide), rows),
            ArrayViewMut2::from_shape((high, long), out),
        ) else {
            return;
        };
        let mut room = Vec::new();
        for (at, rows) in rows.axis_chunks_iter(Axis(1), ROWS).enumerate() {
            let few = rows.ncols();
            room.resize(few * long, 0.0);
            self.real(at * ROWS..at * ROWS + few, &mut room);
            if let Ok(weights) = ArrayView2::from_shape((few, long), &room[..]) {
                general_mat_mul(1.0, &rows, &weights, 1.0, &mut out);
            }
        }
    }
}

/// Weights of half a byte, two in each of `raw`, as real numbers.
fn of_halves(raw: &[u8], step: f32, out: &mut [f32]) {
    let real = |half: u8| f32::from(half.cast_signed() - 8) * step;
    let (whole, rest) = out.as_chunks_mut::<2>();
    for ([low, high], both) in whole.iter_mut().zip(raw) {
        (*low, *high) = (real(both & 15), real(both >> 4));
    }
    if let (Some(last), Some(both)) = (rest.first_mut(), raw.get(whole.len())) {
        *last = real(both & 15);
    }
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use super::*;
    use crate::kernels::placed;

    fn near(is: &[f32], wanted: &[f32], off: f32) {
        for (is, wanted) in is.iter().zip(wanted) {
            assert!((is - wanted).abs() < off, "{is} is not {wanted}");
        }
    }

    /// Weights that are all different, `lie` as asked, and the same as real numbers.
    fn some(lie: Lie) -> (Packed, Vec<f32>) {
        let count = lie.rows * lie.padded();
        let codes: Vec<u8> = (0..count)
            .map(|at| u8::try_from(at * 7 % 16).unwrap())
            .collect();
        let steps: Vec<f32> = (0..count / lie.few)
            .map(|at| 0.01 * f32::from(u8::try_from(at % 5 + 1).unwrap()))
            .collect();
        let raw: Vec<u8> = if lie.halves {
            codes.chunks(2).map(|two| two[0] | two[1] << 4).collect()
        } else {
            codes.iter().map(|code| code.wrapping_sub(8)).collect()
        };
        let long = raw.len();
        let held = Held::read(&raw[..], long).unwrap();
        let mut real = Vec::new();
        for row in 0..lie.rows {
            for at in 0..lie.long {
                let place = row * lie.padded() + at;
                real.push((f32::from(codes[place]) - 8.0) * steps[place / lie.few]);
            }
        }
        (Packed::new(&held, 0..long, lie, steps).unwrap(), real)
    }

    #[test]
    fn rows_multiplied_in_a_few_bits_are_those_of_the_real_weights() {
        for (rows, long, few, halves) in [
            (300, 192, 64, true),
            (16, 48, 64, true),
            (5, 33, 64, true),
            (130, 72, 36, false),
            (1, 18, 9, false),
        ] {
            let lie = Lie {
                rows,
                long,
                few,
                halves,
            };
            let (packed, real) = some(lie);
            assert_eq!(packed.all(), real);
            let sound: Vec<f32> = (0..7 * long)
                .map(|at| f32::from(u8::try_from(at * 31 % 251).unwrap()) / 125.0 - 1.0)
                .collect();
            let (mut out, mut true_) = (vec![0.0; 7 * rows], vec![0.0; 7 * rows]);
            packed.times(&sound, &mut out, 0.0);
            packed.times(&sound, &mut out, 1.0);
            placed(&sound, &real, (&mut true_, 0.0), (long, rows));
            for (is, wanted) in out.iter().zip(&true_) {
                assert!(
                    (is - 2.0 * wanted).abs() < 2e-4,
                    "{is} is not {wanted} twice"
                );
            }
        }
    }

    /// They are rounded to a hundred and twenty-seventh of the largest, and each weight here is a tenth at most.
    #[test]
    fn a_few_rows_by_weights_of_a_byte_are_near_those_of_the_real_weights() {
        for (rows, long) in [(300, 512), (5, 33), (1, 700)] {
            let lie = Lie {
                rows,
                long,
                few: long,
                halves: false,
            };
            let (packed, real) = some(lie);
            for high in [1, 3, 4, 8] {
                let sound: Vec<f32> = (0..high * long)
                    .map(|at| f32::from(u8::try_from(at * 31 % 251).unwrap()) / 125.0 - 1.0)
                    .collect();
                let (mut out, mut true_) = (vec![1.0; high * rows], vec![1.0; high * rows]);
                packed.times(&sound, &mut out, 1.0);
                placed(&sound, &real, (&mut true_, 1.0), (long, rows));
                near(&out, &true_, 0.2);
            }
            let last = packed.chosen(&[rows - 1]).unwrap();
            assert_eq!(last.all(), real[(rows - 1) * long..]);
            assert!(packed.chosen(&[rows]).is_none());
        }
    }

    #[test]
    fn rows_multiplied_the_other_way_are_those_of_the_real_weights() {
        let lie = Lie {
            rows: 150,
            long: 70,
            few: 64,
            halves: true,
        };
        let (packed, real) = some(lie);
        let sound: Vec<f32> = (0..3 * 150)
            .map(|at| f32::from(u8::try_from(at * 31 % 251).unwrap()) / 125.0 - 1.0)
            .collect();
        let mut out = vec![1.0; 3 * 70];
        packed.back(&sound, &mut out);
        let mut true_ = vec![0.0; 3 * 70];
        crate::kernels::product(&sound, &real, &mut true_, (150, 70));
        for (is, wanted) in out.iter().zip(&true_) {
            assert!(
                (is - 1.0 - wanted).abs() < 1e-4,
                "{is} is not {wanted} and one"
            );
        }
    }

    #[test]
    fn weights_that_are_fewer_than_said_are_refused() {
        let held = Held::read(&[0; 64][..], 64).unwrap();
        let lie = Lie {
            rows: 2,
            long: 60,
            few: 64,
            halves: true,
        };
        let new = |at: Range<usize>, steps| Packed::new(&held, at, lie, vec![1.0; steps]);
        assert!(new(0..64, 2).is_ok());
        for (at, steps) in [(0..63, 2), (1..65, 2), (0..64, 1)] {
            assert_eq!(new(at, steps).unwrap_err(), Unlike);
        }
    }
}
