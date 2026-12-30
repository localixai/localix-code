//! The two steps nearly all of the time goes to: rows by columns, and the sums along a sound.
use crate::numbers::bend;
use crate::os::{Multiplies as _, Native};
use ndarray::linalg::general_mat_mul;
use ndarray::{ArrayView2, ArrayViewMut2};
use rayon::prelude::*;

/// Below so many multiplications one thread is done before others have begun.
const ALONE: usize = 200_000;
/// So many places at a time are bent by a thread.
const PLACES: usize = 16;

/// `out` (`high` by `wide`) is `a` (`high` by `deep`) by `b` (`deep` by `wide`).
pub(crate) fn product(a: &[f32], b: &[f32], out: &mut [f32], (deep, wide): (usize, usize)) {
    let high = out.len() / wide.max(1);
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

/// Every place of `a` (`deep` channels each) by `weights` (`wide` rows of `deep`), a place after another.
pub(crate) fn placed(a: &[f32], weights: &[f32], out: &mut [f32], (deep, wide): (usize, usize)) {
    let part = |a: &[f32], out: &mut [f32]| {
        let high = out.len() / wide;
        if let (Ok(a), Ok(weights), Ok(mut out)) = (
            ArrayView2::from_shape((high, deep), a),
            ArrayView2::from_shape((wide, deep), weights),
            ArrayViewMut2::from_shape((high, wide), out),
        ) {
            general_mat_mul(1.0, &a, &weights.t(), 0.0, &mut out);
        }
    };
    if Native::IS_ONE {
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
pub(crate) fn bent(places: &mut [f32], shift: &[f32]) {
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
pub(crate) fn turned(rows: &[f32], wide: usize, shift: Option<&[f32]>, out: &mut Vec<f32>) {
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
pub(crate) fn alone(sound: &[f32], weights: &[f32], long: usize, apart: usize) -> Vec<f32> {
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
pub(crate) fn all(
    sound: &[f32],
    weights: &[f32],
    long: usize,
    few: usize,
    apart: usize,
) -> Vec<f32> {
    let channels = sound.len() / long.max(1);
    let left = long - (few - 1) * apart;
    let goes = weights.len() / (channels * few).max(1);
    let mut out = vec![0.0; goes * left];
    if few == 1 {
        product(weights, sound, &mut out, (channels, long));
        return out;
    }
    let mut laid = Vec::with_capacity(channels * few * left);
    for sound in sound.chunks_exact(long) {
        for at in 0..few {
            laid.extend_from_slice(&sound[at * apart..at * apart + left]);
        }
    }
    product(weights, &laid, &mut out, (channels * few, left));
    out
}
