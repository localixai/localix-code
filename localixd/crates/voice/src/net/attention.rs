//! How the moments of a sound look at one another: for each, the shares of all the others in what is made of it, by what they
//! hold and by how far off they are.

use localixd_nets::kernels::{Columns, gathered, matched};
use localixd_nets::numbers::{count, more, shares, tanh};

use super::file::{Damaged, File};
use super::parts::Through;

/// The shares, worked out once for a layer and used by all that gathers in it.
#[derive(Debug, Clone)]
pub(super) struct Attention {
    asks: Through,
    far: Through,
    heads: usize,
    ask: usize,
    place: usize,
}

impl Attention {
    /// `ask` numbers a head asks with, and `place` it asks how far with.
    pub(super) fn read(
        file: &File,
        name: &str,
        wide: usize,
        (heads, ask, place, near): (usize, usize, usize, usize),
    ) -> Result<Self, Damaged> {
        let asks = file.through(&format!("{name}.in_proj"), wide)?;
        let far = file.through(&format!("{name}.linear_pos"), near)?;
        if asks.wide() != heads * (2 * ask + place) || far.wide() != heads * place {
            return Err(format!("its table {name} is for another count of heads").into());
        }
        Ok(Self {
            asks,
            far,
            heads,
            ask,
            place,
        })
    }

    /// For each head, a row for each of the `high` moments, with the share of every moment in it. `apart`: what each
    /// distance is told as ([`distances`]).
    pub(super) fn of(&self, rows: &[f32], high: usize, apart: &[f32]) -> Vec<f32> {
        let (heads, ask, place) = (self.heads, self.ask, self.place);
        let all = self.asks.of(rows, high);
        let row = self.asks.wide();
        let far = self.far.of(apart, 2 * high - 1);
        let cut = |from: usize| Columns {
            table: &all,
            row,
            from,
            wide: ask,
        };
        let mut out = vec![0.0; heads * high * high];
        // The distances of one head, a line for each number it asks with.
        let mut lines = vec![0.0; place * (2 * high - 1)];
        for (head, out) in out.chunks_exact_mut(high * high).enumerate() {
            matched(cut(head * ask), cut((heads + head) * ask), out);
            for (at, far) in far.chunks_exact(heads * place).enumerate() {
                for (one, far) in far[head * place..(head + 1) * place].iter().enumerate() {
                    lines[one * (2 * high - 1) + at] = *far;
                }
            }
            shared(out, high, &lines, |at| {
                &all[at * row + 2 * heads * ask + head * place..][..place]
            });
        }
        out
    }
}

/// How well each moment goes with each other, made shares of one: how far off the other is counts too. `lines` has, for each
/// number a moment asks how far with, what every distance is worth to it, from the farthest before to the farthest after.
pub(super) fn shared<'a>(
    out: &mut [f32],
    high: usize,
    lines: &[f32],
    asked: impl Fn(usize) -> &'a [f32],
) {
    for (at, out) in out.chunks_exact_mut(high).enumerate() {
        for (line, by) in lines.chunks_exact(2 * high - 1).zip(asked(at)) {
            for (to, one) in out.iter_mut().zip(&line[high - 1 - at..]) {
                *to = more(*by, *one, *to);
            }
        }
        shares(out);
    }
}

/// Every distance from `high - 1` moments before to as many after, told in `wide` numbers: finely near by and coarsely far off.
pub(super) fn distances(high: usize, wide: usize) -> Vec<f32> {
    let near = count(wide).sqrt();
    let mut out = vec![0.0; (2 * high - 1) * wide];
    for (at, row) in out.chunks_exact_mut(wide).enumerate() {
        let off = count(at) - count(high - 1);
        let squeezed = near * off.signum() * ((off.abs() + near).ln() - near.ln());
        let turn = (squeezed * std::f32::consts::TAU / count(wide)).atan();
        for (one, two) in row.as_chunks_mut::<2>().0.iter_mut().enumerate() {
            let (sine, cosine) = (turn * count(one + 1)).sin_cos();
            *two = [cosine, sine];
        }
        if let Some(last) = row.last_mut() {
            *last = 1.0;
        }
    }
    out
}

/// Gathers a few numbers of every moment, by the shares of each head.
#[derive(Debug, Clone)]
pub(super) struct Gathers {
    gives: Through,
    takes: Through,
    heads: usize,
}

impl Gathers {
    pub(super) fn read(
        file: &File,
        name: &str,
        wide: usize,
        heads: usize,
    ) -> Result<Self, Damaged> {
        let gives = file.through(&format!("{name}.in_proj"), wide)?;
        let takes = file.through(&format!("{name}.out_proj"), gives.wide())?;
        if gives.wide() % heads != 0 || takes.wide() != wide {
            return Err(format!("its table {name} is for another count of heads").into());
        }
        Ok(Self {
            gives,
            takes,
            heads,
        })
    }

    /// What is gathered is added to `rows`.
    pub(super) fn add(&self, rows: &mut [f32], high: usize, attention: &[f32]) {
        let given = self.gives.of(rows, high);
        let row = self.gives.wide();
        let wide = row / self.heads;
        let mut out = vec![0.0; high * row];
        for (head, shares) in attention.chunks_exact(high * high).enumerate() {
            let from = Columns {
                table: &given,
                row,
                from: head * wide,
                wide,
            };
            gathered(shares, from, &mut out, (row, head * wide));
        }
        self.takes.add(&out, rows);
    }
}

/// Gathers by the shares of the first head alone, between two gates.
#[derive(Debug, Clone)]
pub(super) struct Gated {
    gives: Through,
    takes: Through,
}

impl Gated {
    pub(super) fn read(file: &File, name: &str, wide: usize) -> Result<Self, Damaged> {
        let gives = file.through(&format!("{name}.in_proj"), wide)?;
        let takes = file.through(&format!("{name}.out_proj"), gives.wide() / 3)?;
        if gives.wide() % 3 != 0 || takes.wide() != wide {
            return Err(format!("its table {name} is of another width").into());
        }
        Ok(Self { gives, takes })
    }

    /// What is gathered is added to `rows`.
    pub(super) fn add(&self, rows: &mut [f32], high: usize, attention: &[f32]) {
        let given = self.gives.of(rows, high);
        let wide = self.gives.wide() / 3;
        let mut held = vec![0.0; high * wide];
        for (held, given) in held
            .chunks_exact_mut(wide)
            .zip(given.chunks_exact(3 * wide))
        {
            let (gate, rest) = given.split_at(wide);
            for ((to, gate), one) in held.iter_mut().zip(gate).zip(rest) {
                *to = one * tanh(*gate);
            }
        }
        let mut out = vec![0.0; high * wide];
        let from = Columns {
            table: &held,
            row: wide,
            from: 0,
            wide,
        };
        gathered(&attention[..high * high], from, &mut out, (wide, 0));
        for (out, given) in out.chunks_exact_mut(wide).zip(given.chunks_exact(3 * wide)) {
            for (to, gate) in out.iter_mut().zip(&given[2 * wide..]) {
                *to *= gate;
            }
        }
        self.takes.add(&out, rows);
    }
}
