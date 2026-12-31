//! A sound as a picture of its pitches: for every hundredth of a second, how much there is of each of eighty, closer together
//! where people hear them so. Worked out as the makers of the nets did it for what they taught them with.

use std::f64::consts::PI;

use localixd_nets::numbers::short;

/// How many pitches are told apart.
pub(crate) const BINS: usize = 80;
/// Samples looked at for one moment.
const LONG: usize = 400;
/// Samples from one moment to the next.
const STEP: usize = 160;
/// The transform is over so many, the last of them noughts.
const WHOLE: usize = 512;
const HALF: usize = WHOLE / 2;

/// One pitch: the first of the transform's numbers it takes, and how much of each from there.
#[derive(Debug, Clone)]
struct Pitch {
    from: usize,
    shares: Vec<f32>,
}

/// What makes the picture, its tables worked out once.
#[derive(Debug, Clone)]
pub(crate) struct Spectrum {
    window: Vec<f32>,
    pitches: Vec<Pitch>,
    /// The turns of the transform: cosine and sine of each part of a circle.
    turns: Vec<[f32; 2]>,
}

fn wide(n: usize) -> f64 {
    f64::from(u32::try_from(n).unwrap_or(u32::MAX))
}

/// Where a pitch of so many hertz stands among those people tell apart.
fn heard(hertz: f64) -> f64 {
    1127.0 * (1.0 + hertz / 700.0).ln()
}

impl Default for Spectrum {
    fn default() -> Self {
        let window = (0..LONG).map(|at| {
            let part = 2.0 * PI * wide(at) / wide(LONG - 1);
            short(0.5_f64.mul_add(-part.cos(), 0.5).powf(0.85))
        });
        let (low, high) = (heard(20.0), heard(7600.0));
        let apart = (high - low) / wide(BINS + 1);
        let pitches = (0..BINS).map(|bin| {
            let left = wide(bin).mul_add(apart, low);
            // How much a number of the transform counts: all at the middle of the pitch, none at its sides.
            let share = |at: usize| {
                let off = (heard(wide(at) * 16_000.0 / wide(WHOLE)) - left) / apart;
                short(off.min(2.0 - off).max(0.0))
            };
            let from = (0..HALF).find(|at| share(*at) > 0.0).unwrap_or(HALF);
            let shares = (from..HALF).map(share).take_while(|share| *share > 0.0);
            Pitch {
                from,
                shares: shares.collect(),
            }
        });
        let turns = (0..HALF).map(|at| {
            let (sine, cosine) = (-2.0 * PI * wide(at) / wide(WHOLE)).sin_cos();
            [short(cosine), short(sine)]
        });
        Self {
            window: window.collect(),
            pitches: pitches.collect(),
            turns: turns.collect(),
        }
    }
}

impl Spectrum {
    /// How many moments a sound of `long` samples has.
    pub(crate) const fn moments(long: usize) -> usize {
        (long + STEP / 2) / STEP
    }

    /// The picture of `sound`, samples at 16 kHz between minus one and one: a row of [`BINS`] for each moment.
    pub(crate) fn of(&self, sound: &[f32]) -> Vec<f32> {
        let mut out = vec![0.0; Self::moments(sound.len()) * BINS];
        let mut taken = [0.0; LONG];
        for (at, out) in out.as_chunks_mut::<BINS>().0.iter_mut().enumerate() {
            taking(sound, at * STEP + STEP / 2, &mut taken);
            self.moment(&mut taken, out);
        }
        out
    }

    fn moment(&self, taken: &mut [f32; LONG], out: &mut [f32]) {
        let middle = taken.iter().sum::<f32>() / 400.0;
        // What is steady goes, and the high pitches are raised to where the low ones are.
        let mut before = taken[0] - middle;
        for one in taken.iter_mut() {
            let now = *one - middle;
            *one = now - 0.97 * before;
            before = now;
        }
        // Two real numbers go through the transform as one: the even ones and the odd ones.
        let mut all = [[0.0_f32; 2]; HALF];
        let twos = taken.as_chunks::<2>().0.iter();
        for ((to, two), window) in all.iter_mut().zip(twos).zip(self.window.as_chunks::<2>().0) {
            *to = [two[0] * window[0], two[1] * window[1]];
        }
        self.transform(&mut all);
        let power = self.power(&all);
        for (out, pitch) in out.iter_mut().zip(&self.pitches) {
            let taken = pitch.shares.iter().zip(&power[pitch.from..]);
            let sum: f32 = taken.map(|(share, power)| share * power).sum();
            *out = sum.max(f32::EPSILON).ln();
        }
    }

    /// The transform in place: the numbers in the order of their bits turned over, then pairs, pairs of pairs, and so on.
    fn transform(&self, all: &mut [[f32; 2]; HALF]) {
        for at in 0..HALF {
            let to = at.reverse_bits() >> (usize::BITS - HALF.trailing_zeros());
            if to > at {
                all.swap(at, to);
            }
        }
        let mut long = 1;
        while long < HALF {
            for block in all.chunks_exact_mut(2 * long) {
                let (first, second) = block.split_at_mut(long);
                let turns = self.turns.iter().step_by(HALF / long);
                for ((a, b), [cosine, sine]) in first.iter_mut().zip(second).zip(turns) {
                    let turned = [b[0] * cosine - b[1] * sine, b[0] * sine + b[1] * cosine];
                    *b = [a[0] - turned[0], a[1] - turned[1]];
                    *a = [a[0] + turned[0], a[1] + turned[1]];
                }
            }
            long *= 2;
        }
    }

    /// How much there is of each of the transform's pitches, the two halves told apart again.
    fn power(&self, all: &[[f32; 2]; HALF]) -> [f32; HALF] {
        let mut out = [0.0; HALF];
        for (at, out) in out.iter_mut().enumerate() {
            let ([a, b], [c, d]) = (all[at], all[(HALF - at) % HALF]);
            let (even, odd) = (
                [a.midpoint(c), 0.5 * (b - d)],
                [b.midpoint(d), 0.5 * (c - a)],
            );
            let [cosine, sine] = self.turns[at];
            let real = even[0] + odd[0] * cosine - odd[1] * sine;
            let other = even[1] + odd[0] * sine + odd[1] * cosine;
            *out = real * real + other * other;
        }
        out
    }
}

/// The samples around `middle`; past an end of the sound it is heard backwards.
fn taking(sound: &[f32], middle: usize, out: &mut [f32; LONG]) {
    let begins = middle.checked_sub(LONG / 2);
    if let Some(whole) = begins.and_then(|from| sound.get(from..)?.first_chunk()) {
        *out = *whole;
        return;
    }
    let round = 2 * sound.len();
    for (at, to) in out.iter_mut().enumerate() {
        // Counted from as many rounds before the sound as keep it above nought.
        let place = (middle + at + LONG * round - LONG / 2) % round;
        *to = sound[place.min(round - 1 - place)];
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tone_is_loudest_at_its_own_pitch_and_the_end_is_heard_backwards() {
        let spectrum = Spectrum::default();
        let tone = |hertz: f64| -> Vec<f32> {
            let sample = |at| short((2.0 * PI * hertz * wide(at) / 16_000.0).sin() * 0.5);
            (0..4_000).map(sample).collect()
        };
        for hertz in [200.0, 1_000.0, 4_000.0] {
            let picture = spectrum.of(&tone(hertz));
            assert_eq!(picture.len(), 25 * BINS);
            for row in picture.as_chunks::<BINS>().0 {
                let loudest = (0..BINS)
                    .max_by(|a, b| row[*a].total_cmp(&row[*b]))
                    .unwrap();
                let apart = (heard(7600.0) - heard(20.0)) / wide(BINS + 1);
                let wanted = (heard(hertz) - heard(20.0)) / apart - 1.0;
                assert!(
                    (wide(loudest) - wanted).abs() <= 1.0,
                    "{hertz}: {loudest}, {wanted}"
                );
            }
        }
        let sound = [1.0, 2.0, 3.0];
        let mut out = [0.0; LONG];
        taking(&sound, 1, &mut out);
        assert_eq!(
            out[LONG / 2 - 2..LONG / 2 + 5],
            [1.0, 1.0, 2.0, 3.0, 3.0, 2.0, 1.0]
        );
    }

    #[test]
    fn silence_is_the_least_there_is_and_no_sound_has_no_moment() {
        let spectrum = Spectrum::default();
        assert_eq!(spectrum.of(&[]).len(), 0);
        let least = f32::EPSILON.ln();
        assert!(
            spectrum
                .of(&[0.0; 1_600])
                .iter()
                .all(|one| (one - least).abs() < 1e-6)
        );
    }
}
