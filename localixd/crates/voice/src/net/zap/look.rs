//! How the moments of a sound look at one another in the newer net: how far off another is counts by waves of sixty-four
//! lengths, and beside what is gathered stands the middle of all that came before.

use std::f64::consts::{E, PI};

use localixd_nets::kernels::{Columns, gathered, matched};
use localixd_nets::numbers::{count, more, short, sigmoid};

use super::layer::{Loud, Sizes};
use super::line;
use crate::net::attention::shared;
use crate::net::file::{Damaged, File};
use crate::net::parts::Through;

/// How many lengths of waves there are.
const WAVES: usize = 64;

/// The look: who asks, who gives, and what is made of what was gathered.
#[derive(Debug, Clone)]
pub(super) struct Look {
    loud: Loud,
    asks: Through,
    /// For each number a head asks how far with, how much each wave counts.
    far: Vec<f32>,
    gives: Through,
    before: Vec<f32>,
    takes: Through,
    sizes: Sizes,
}

impl Look {
    pub(super) fn read(file: &File, name: &str, sizes: Sizes) -> Result<Self, Damaged> {
        let Sizes {
            wide, heads, ask, ..
        } = sizes;
        let of = |part: &str| format!("{name}.{part}");
        let given = heads * sizes.give;
        let look = Self {
            loud: Loud::read(file, &of("in_norm"))?,
            asks: file.through(&of("qkp_in_proj"), wide)?,
            far: file.numbers(&of("rel_pos.weight"), heads * sizes.place * 2 * WAVES)?,
            gives: file.through(&of("vg_in_proj"), wide)?,
            before: file.numbers(&of("weighted_mean.weights"), given)?,
            takes: file.through(&of("out_proj"), given)?,
            sizes,
        };
        let asked = heads * (2 * ask + sizes.place);
        if look.asks.wide() != asked || look.gives.wide() != 3 * given || look.takes.wide() != wide
        {
            return Err(format!("its table {name} is for another count of heads").into());
        }
        Ok(look)
    }

    /// What is gathered is added to `rows`: they give it, and who looks at whom is asked by what they `were` before.
    pub(super) fn add(&self, rows: &mut [f32], were: &[f32], high: usize, waves: &[f32]) {
        let Sizes {
            wide,
            heads,
            ask,
            place,
            give,
            ..
        } = self.sizes;
        let mut were = were.to_vec();
        self.loud.of(&mut were, wide);
        let mut asked = self.asks.of(&were, high);
        let row = self.asks.wide();
        let part = count(ask).sqrt().recip();
        for asked in asked.chunks_exact_mut(row) {
            asked[..heads * ask].iter_mut().for_each(|one| *one *= part);
        }
        let given = heads * give;
        let mut all = self.gives.of(rows, high);
        for all in all.chunks_exact_mut(3 * given) {
            let (ones, gates) = all.split_at_mut(given);
            for (one, gate) in ones.iter_mut().zip(gates) {
                *one *= sigmoid(*gate);
            }
        }
        // For each number of each head, what every distance is worth.
        let far = line(&self.far, waves, 2 * WAVES);
        let lines = place * (2 * high - 1);
        let mut out = vec![0.0; high * given];
        let mut shares = vec![0.0; high * high];
        for head in 0..heads {
            let cut = |from: usize| Columns {
                table: &asked,
                row,
                from,
                wide: ask,
            };
            matched(cut(head * ask), cut((heads + head) * ask), &mut shares);
            shared(
                &mut shares,
                high,
                &far[head * lines..(head + 1) * lines],
                |at| &asked[at * row + 2 * heads * ask + head * place..][..place],
            );
            let from = Columns {
                table: &all,
                row: 3 * given,
                from: head * give,
                wide: give,
            };
            gathered(&shares, from, &mut out, (given, head * give));
        }
        self.gated(&mut out, &all);
        self.takes.add(&out, rows);
    }

    /// Beside what was gathered, the middle of all before; both through the second gate.
    fn gated(&self, out: &mut [f32], all: &[f32]) {
        let given = self.before.len();
        let mut sums = vec![0.0; given];
        for (at, (out, all)) in out
            .chunks_exact_mut(given)
            .zip(all.chunks_exact(3 * given))
            .enumerate()
        {
            let part = 1.0 / count(at + 1);
            let more_ = sums.iter_mut().zip(all).zip(&self.before);
            for ((to, ((sum, one), before)), gate) in
                out.iter_mut().zip(more_).zip(&all[2 * given..])
            {
                *sum += one;
                *to = more(*sum * part, *before, *to) * sigmoid(*gate);
            }
        }
    }
}

/// Every distance from `high - 1` moments before to as many after, told as how it stands on each wave: each is a small hill
/// of lengths rather than one, so that far off they all come to nothing.
pub(super) fn waves(high: usize) -> Vec<f32> {
    let wide = |n: usize| f64::from(u32::try_from(n).unwrap_or(u32::MAX));
    let (low, most) = (0.001_f64.ln(), 1.001_f64.ln());
    let length = |at: usize| PI * (E.powf(low + (most - low) * wide(at) / wide(WAVES - 1)) - 0.001);
    let mut lengths: Vec<f64> = (0..WAVES).map(length).collect();
    lengths[0] = 0.0;
    let apart = |at: usize| lengths[at] - lengths[at - 1];
    let hills: Vec<[f64; 3]> = (0..WAVES)
        .map(|at| {
            [
                lengths[at],
                apart(at.max(1)),
                apart((at + 1).min(WAVES - 1)),
            ]
        })
        .collect();
    let mut out = vec![0.0; (2 * high - 1) * 2 * WAVES];
    let middle = (high - 1) * 2 * WAVES;
    out[middle..middle + WAVES].fill(1.0);
    for off in 1..high {
        let far = wide(off);
        for (at, [length, left, right]) in hills.iter().enumerate() {
            let around = |of: fn(f64) -> f64| {
                let here = of(length * far);
                let side = |apart: &f64, to: f64| (here - of(to * far)) / (apart * far * far);
                let sides = side(right, length - right) + side(left, length + left);
                short(sides / (0.5 * (left + right)))
            };
            let (even, odd) = (around(f64::cos), around(f64::sin));
            let (after, before) = (middle + off * 2 * WAVES + at, middle - off * 2 * WAVES + at);
            (out[after], out[before]) = (even, even);
            (out[after + WAVES], out[before + WAVES]) = (odd, -odd);
        }
    }
    out
}
