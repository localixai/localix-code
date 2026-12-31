//! Which language is spoken, told from a second of speech or more by a small net that knows seventy-eight of them and hears no
//! words. What it is told may be spoken decides the rest: a language that is not among them counts for the near ones that are.

use localixd_nets::kernels::{Columns, gathered, matched};
use localixd_nets::numbers::{bend, count, ln, more, shares, sum};

use crate::net::Through;

mod file;
mod pitches;

use pitches::{BINS, Pitches, STEP};

/// The most it listens to: thirty seconds.
const MOST: usize = 480_000;
/// Two kinds of one language that this net has names of their own for.
const KINDS: [(&str, &str); 2] = [("ckb", "ku"), ("kmr", "ku")];
/// Its name for a language it does not know.
const OTHER: &str = "other";

/// A language it knows, and those that sound like it.
#[derive(Debug, Clone)]
struct Known {
    code: String,
    near: Vec<String>,
}

/// Brings each row to a middle of nought and a width of one, then to its own scale.
#[derive(Debug, Clone)]
struct Level([Vec<f32>; 2]);

/// A layer: every moment looks at all the others, and each is widened and narrowed.
#[derive(Debug, Clone)]
struct Layer {
    levels: [Level; 2],
    /// What a moment asks, what it is asked by, and what it gives.
    asks: [Through; 3],
    takes: Through,
    widens: Through,
    narrows: Through,
}

/// The net.
#[derive(Debug, Clone)]
pub(crate) struct Languages {
    known: Vec<Known>,
    pitches: Pitches,
    heads: usize,
    /// The two sums over neighbours a sound begins with, the second over every other moment.
    sums: [Through; 2],
    layers: Vec<Layer>,
    level: Level,
    /// How much each moment counts in the whole.
    counts: Through,
    whole: Level,
    tells: Through,
}

impl Level {
    fn of(&self, rows: &mut [f32]) {
        let [scale, shift] = &self.0;
        for row in rows.chunks_exact_mut(scale.len()) {
            let wide = count(row.len());
            let middle = sum(row, |one| one) / wide;
            let square = sum(row, |one| (one - middle) * (one - middle)) / wide;
            let by = (square + 1e-5).sqrt().recip();
            for ((one, scale), shift) in row.iter_mut().zip(scale).zip(shift) {
                *one = more((*one - middle) * by, *scale, *shift);
            }
        }
    }
}

/// Where a moment stands in the sound, told in `wide` numbers.
fn place(at: usize, wide: usize, out: &mut [f32]) {
    let part = wide / 2;
    let (sines, cosines) = out.split_at_mut(part);
    for (one, (sine, cosine)) in sines.iter_mut().zip(cosines).enumerate() {
        let slow = (-(10_000.0_f32.ln()) * count(one) / count(part - 1)).exp();
        let (a, b) = (count(at) * slow).sin_cos();
        *sine += a;
        *cosine += b;
    }
}

/// Every `step`th moment of `rows` with the two beside it, each number of the three together.
fn beside(rows: &[f32], wide: usize, step: usize) -> Vec<f32> {
    let high = rows.len() / wide;
    let mut laid = vec![0.0; high / step * 3 * wide];
    for (at, laid) in laid.chunks_exact_mut(3 * wide).enumerate() {
        for tap in 0..3 {
            let from = (at * step + tap).checked_sub(1).filter(|from| *from < high);
            let Some(from) = from else {
                continue;
            };
            for (place, one) in rows[from * wide..(from + 1) * wide].iter().enumerate() {
                laid[place * 3 + tap] = *one;
            }
        }
    }
    laid
}

impl Languages {
    /// The likeliest of `codes` that `speech` is in, by its place among them, and how likely.
    pub(crate) fn likeliest(&self, speech: &[f32], codes: &[&str]) -> Option<(usize, f32)> {
        if speech.is_empty() {
            return None;
        }
        let shares = self.shares(&speech[..speech.len().min(MOST)]);
        likeliest(&self.known, &shares, codes)
    }

    /// How likely each language it knows is.
    fn shares(&self, speech: &[f32]) -> Vec<f32> {
        // Whole fiftieths of a second, of which the last is made whole.
        let mut sound = speech.to_vec();
        sound.resize(speech.len().next_multiple_of(2 * STEP), 0.0);
        let mut rows = self.pitches.of(&sound);
        let mut wide = BINS;
        for (sum, step) in self.sums.iter().zip([1, 2]) {
            let high = rows.len() / wide / step;
            rows = sum.of(&beside(&rows, wide, step), high);
            for one in &mut rows {
                *one = bend(*one);
            }
            wide = sum.wide();
        }
        for (at, row) in rows.chunks_exact_mut(wide).enumerate() {
            place(at, wide, row);
        }
        for layer in &self.layers {
            layer.of(&mut rows, self.heads);
        }
        // What stands for the silence at the end counts for nothing.
        rows.truncate((speech.len() / (2 * STEP)).max(1) * wide);
        self.level.of(&mut rows);
        let mut counts = self.counts.of(&rows, rows.len() / wide);
        shares(&mut counts);
        let mut whole = vec![0.0; wide];
        for (row, share) in rows.chunks_exact(wide).zip(&counts) {
            for (to, one) in whole.iter_mut().zip(row) {
                *to = more(*share, *one, *to);
            }
        }
        self.whole.of(&mut whole);
        let mut all = self.tells.of(&whole, 1);
        shares(&mut all);
        all
    }
}

impl Layer {
    fn of(&self, rows: &mut [f32], heads: usize) {
        let wide = self.takes.wide();
        let (high, part) = (rows.len() / wide, wide / heads);
        let mut now = rows.to_vec();
        self.levels[0].of(&mut now);
        let [mut asks, asked, gives] = self.asks.each_ref().map(|one| one.of(&now, high));
        let by = count(part).sqrt().recip();
        for one in &mut asks {
            *one *= by;
        }
        let mut out = vec![0.0; high * wide];
        let mut looks = vec![0.0; high * high];
        for head in 0..heads {
            let cut = |table| Columns {
                table,
                row: wide,
                from: head * part,
                wide: part,
            };
            matched(cut(&asks), cut(&asked), &mut looks);
            looks.chunks_exact_mut(high).for_each(shares);
            gathered(&looks, cut(&gives), &mut out, (wide, head * part));
        }
        self.takes.add(&out, rows);
        let mut now = rows.to_vec();
        self.levels[1].of(&mut now);
        let mut wider = self.widens.of(&now, high);
        for one in &mut wider {
            *one = bend(*one);
        }
        self.narrows.add(&wider, rows);
    }
}

/// `code` without what kind of the language it is.
fn plain(code: &str) -> &str {
    let code = code.split(['-', '_']).next().unwrap_or(code);
    KINDS
        .iter()
        .find(|kind| kind.0 == code)
        .map_or(code, |kind| kind.1)
}

/// The likeliest of `codes`: what is spoken in none of them counts for the likelier of the near ones that are, and for none
/// where there is none.
fn likeliest(known: &[Known], likely: &[f32], codes: &[&str]) -> Option<(usize, f32)> {
    let place = |code: &str| {
        codes
            .iter()
            .position(|one| plain(one).eq_ignore_ascii_case(plain(code)))
    };
    let of = |code: &str| {
        let at = known.iter().position(|known| known.code == code)?;
        Some((*likely.get(at)?, place(code)?))
    };
    let mut all = vec![0.0; codes.len()];
    let mut other = 0.0;
    for (known, likely) in known.iter().zip(likely) {
        let near = || {
            known
                .near
                .iter()
                .filter_map(|near| of(near))
                .max_by(|a, b| a.0.total_cmp(&b.0))
        };
        let to = place(&known.code).or_else(|| near().map(|near| near.1));
        match to {
            Some(to) if known.code != OTHER => all[to] += likely,
            Some(_) | None => other += likely,
        }
    }
    let whole: f32 = all.iter().sum::<f32>() + other;
    let best = all.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1))?;
    (*best.1 > 0.0).then(|| (best.0, best.1 / whole))
}

/// The logarithm the pictures of this net are told in.
fn tenfold(x: f32) -> f32 {
    ln(x) * std::f32::consts::LOG10_E
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_language_nobody_speaks_counts_for_the_near_one_that_is_spoken() {
        let known = [
            ("ru", "uk,be"),
            ("uk", "ru,be"),
            ("be", "ru,uk"),
            ("en", ""),
            ("other", ""),
            ("ckb", "kmr"),
        ];
        let known = known.map(|(code, near)| Known {
            code: code.to_owned(),
            near: near.split(',').map(str::to_owned).collect(),
        });
        let told = |likely: [f32; 6], codes: &[&str]| likeliest(&known, &likely, codes);
        let (at, share) = told([0.3, 0.1, 0.2, 0.3, 0.1, 0.0], &["en", "ru"]).unwrap_or_default();
        assert_eq!(at, 1);
        assert!((share - 0.6).abs() < 1e-6);
        // Between two that are near, the likelier takes it.
        assert_eq!(
            told([0.2, 0.3, 0.2, 0.2, 0.1, 0.0], &["ru", "uk"]).map(|told| told.0),
            Some(1)
        );
        assert_eq!(
            told([0.0, 0.0, 0.0, 0.1, 0.0, 0.9], &["en", "ku"]).map(|told| told.0),
            Some(1)
        );
        assert_eq!(told([0.0; 6], &["en"]), None);
        assert_eq!(told([1.0; 6], &[]), None);
    }
}
