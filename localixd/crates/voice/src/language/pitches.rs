//! The picture of a sound the net that tells languages was taught with: as many pitches as the other nets have, but over windows
//! of another shape, told against the loudest of the whole.

use std::f64::consts::PI;

use localixd_nets::kernels::placed;
use localixd_nets::numbers::short;

use super::tenfold;

/// How many pitches are told apart.
pub(super) const BINS: usize = 80;
/// Samples from one moment to the next.
pub(super) const STEP: usize = 160;
/// Samples looked at for one moment.
const LONG: usize = 400;

/// What makes the picture.
#[derive(Debug, Clone)]
pub(super) struct Pitches {
    /// How much each part of the transform counts for each pitch, as the net's file has it.
    filters: Vec<f32>,
    /// A window by each wave of the transform, and then by each a quarter turned.
    waves: Vec<f32>,
}

fn wide(n: usize) -> f64 {
    f64::from(u32::try_from(n).unwrap_or(u32::MAX))
}

impl Pitches {
    /// How many parts the transform has.
    pub(super) const PARTS: usize = LONG / 2 + 1;

    pub(super) fn new(filters: Vec<f32>) -> Self {
        let window = |at: usize| 0.5 - 0.5 * (2.0 * PI * wide(at) / wide(LONG)).cos();
        let turned = |quarter: bool| {
            (0..Self::PARTS).flat_map(move |part| {
                (0..LONG).map(move |at| {
                    let (sine, cosine) = (2.0 * PI * wide(part * at % LONG) / wide(LONG)).sin_cos();
                    short(window(at) * if quarter { sine } else { cosine })
                })
            })
        };
        Self {
            filters,
            waves: turned(false).chain(turned(true)).collect(),
        }
    }

    /// The picture of `sound`, a row of [`BINS`] for each moment.
    pub(super) fn of(&self, sound: &[f32]) -> Vec<f32> {
        let high = sound.len() / STEP;
        let mut taken = Vec::with_capacity(high * LONG);
        let last = sound.len() - 1;
        for at in 0..high {
            for sample in at * STEP..at * STEP + LONG {
                // Past an end the sound is heard backwards.
                let place = sample.abs_diff(LONG / 2);
                let place = if place > last {
                    2 * last - place.min(2 * last)
                } else {
                    place
                };
                taken.push(sound[place]);
            }
        }
        let parts = Self::PARTS;
        let mut both = vec![0.0; high * 2 * parts];
        placed(&taken, &self.waves, (&mut both, 0.0), (LONG, 2 * parts));
        let mut power = Vec::with_capacity(high * parts);
        for both in both.chunks_exact(2 * parts) {
            let (even, odd) = both.split_at(parts);
            power.extend(
                even.iter()
                    .zip(odd)
                    .map(|(even, odd)| even * even + odd * odd),
            );
        }
        let mut out = vec![0.0; high * BINS];
        placed(&power, &self.filters, (&mut out, 0.0), (parts, BINS));
        let mut loudest = f32::MIN;
        for one in &mut out {
            *one = tenfold(one.max(1e-10));
            loudest = loudest.max(*one);
        }
        for one in &mut out {
            *one = (one.max(loudest - 8.0) + 4.0) / 4.0;
        }
        out
    }
}
