//! What is near in a sound: each channel summed over the moments around it. The nets were taught to hear a sound as it comes,
//! so there are two sums: over what came before, and over what is on both sides, which leans to one side at the sound's ends.

use localixd_nets::numbers::sigmoid;

use super::file::{Damaged, File};
use super::parts::{Through, added, near, tapped, turned};

/// The two sums between a gate and a way out.
#[derive(Debug, Clone)]
pub(super) struct Conv {
    gives: Through,
    /// Over the moments up to this one: a row of weights for each moment, a weight in it for each channel.
    before: (Vec<f32>, Vec<f32>),
    /// Over the moments around this one.
    around: (Vec<f32>, Vec<f32>),
    /// How much more the second counts at so many moments from the sound's beginning, and from its end.
    edges: [Vec<f32>; 2],
    takes: Through,
    /// Over how many moments the second goes.
    reach: usize,
}

impl Conv {
    pub(super) fn read(
        file: &File,
        name: &str,
        wide: usize,
        reach: usize,
    ) -> Result<Self, Damaged> {
        let gives = file.through(&format!("{name}.in_proj"), wide)?;
        let takes = file.through(&format!("{name}.out_proj"), wide)?;
        if gives.wide() != 2 * wide || takes.wide() != wide {
            return Err(format!("its table {name} is of another width").into());
        }
        let half = reach / 2 + 1;
        let sum = |part: &str, long: usize| -> Result<_, Damaged> {
            let part = format!("{name}.depthwise_conv.{part}");
            let weights = file.numbers(&format!("{part}.weight"), wide * long)?;
            let shift = file.numbers(&format!("{part}.bias"), wide)?;
            Ok((turned(&weights, long), shift))
        };
        let edges = format!("{name}.depthwise_conv.chunkwise_conv_scale");
        let edges = file.numbers(&edges, 2 * wide * reach)?;
        let (first, last) = edges.split_at(wide * reach);
        Ok(Self {
            gives,
            before: sum("causal_conv", half)?,
            around: sum("chunkwise_conv", reach)?,
            edges: [turned(first, reach), turned(last, reach)],
            takes,
            reach,
        })
    }

    /// The sums are added to `rows`, `high` moments.
    pub(super) fn add(&self, rows: &mut [f32], high: usize) {
        let wide = self.takes.wide();
        let given = self.gives.of(rows, high);
        let half = self.reach / 2;
        // As many noughts before the sound as the first sum looks back.
        let mut sound = vec![0.0; (half + high) * wide];
        let gated = sound[half * wide..].chunks_exact_mut(wide);
        for (to, given) in gated.zip(given.chunks_exact(2 * wide)) {
            let (one, gate) = given.split_at(wide);
            for ((to, one), gate) in to.iter_mut().zip(one).zip(gate) {
                *to = one * sigmoid(*gate);
            }
        }
        let row = |at: usize| &sound[at * wide..(at + 1) * wide];
        let mut out = vec![0.0; high * wide];
        let mut both = vec![0.0; wide];
        for (at, out) in out.chunks_exact_mut(wide).enumerate() {
            let (weights, shift) = &self.before;
            let taps = weights.chunks_exact(wide).enumerate();
            tapped(
                out,
                shift,
                taps.map(|(tap, weights)| (weights, row(at + tap))),
            );
            let (weights, shift) = &self.around;
            // Only over the sound itself: what is past its ends is left out, and made up for at the edges.
            let taps = half.saturating_sub(at)..self.reach.min(high + half - at);
            let taps = taps.map(|tap| (&weights[tap * wide..][..wide], row(at + tap)));
            tapped(&mut both, shift, taps);
            self.edge(&mut both, at, high);
            added(out, &both);
        }
        near(&mut out);
        self.takes.add(&out, rows);
    }

    /// The sum around the moment `at` counts more near the ends of a sound of `high` moments.
    fn edge(&self, sum: &mut [f32], at: usize, high: usize) {
        let from_end = (at + self.reach).checked_sub(high);
        let places = [(at < self.reach).then_some(at), from_end];
        let row = |edge: usize| {
            let (table, place) = (&self.edges[edge], places[edge]?);
            table.get(place * sum.len()..(place + 1) * sum.len())
        };
        match [row(0), row(1)] {
            [None, None] => {}
            [Some(one), None] | [None, Some(one)] => {
                for (to, more) in sum.iter_mut().zip(one) {
                    *to *= 1.0 + more;
                }
            }
            [Some(first), Some(last)] => {
                for ((to, first), last) in sum.iter_mut().zip(first).zip(last) {
                    *to *= 1.0 + first + last;
                }
            }
        }
    }
}
