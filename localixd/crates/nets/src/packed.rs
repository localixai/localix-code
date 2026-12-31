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
mod tests;
