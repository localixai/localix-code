//! One layer of the newer net, and what keeps its rows at one loudness.

use localixd_nets::numbers::{count, more, sigmoid, sum};

use super::look::Look;
use super::shy;
use crate::net::file::{Damaged, File};
use crate::net::parts::{Through, tapped, turned};

/// How large the parts of a layer are.
#[derive(Debug, Clone, Copy)]
pub(super) struct Sizes {
    pub(super) wide: usize,
    pub(super) heads: usize,
    pub(super) ask: usize,
    pub(super) place: usize,
    pub(super) give: usize,
    /// Over how many moments a sum goes; none at nought.
    pub(super) reach: usize,
}

/// Brings every row to one loudness.
#[derive(Debug, Clone, Copy)]
pub(super) struct Loud {
    loud: f32,
    least: f32,
}

impl Loud {
    pub(super) fn read(file: &File, name: &str) -> Result<Self, Damaged> {
        let least = file.numbers(&format!("{name}.eps"), 1)?[0];
        Ok(Self {
            loud: file.numbers(&format!("{name}.scale"), 1)?[0],
            least: (least * least).max(1e-12),
        })
    }

    pub(super) fn of(self, rows: &mut [f32], wide: usize) {
        for row in rows.chunks_exact_mut(wide) {
            let square = sum(row, |one| one * one) / count(wide);
            let by = self.loud / (square + self.least).sqrt();
            for one in row {
                *one *= by;
            }
        }
    }
}

/// Brings each row to the loudness of all before it and itself, so that what is said softly stays softer.
#[derive(Debug, Clone, Copy)]
struct Steady {
    loud: f32,
    more: f32,
    /// As if so many moments of that loudness had come before.
    moments: f32,
    before: f32,
}

impl Steady {
    fn read(file: &File, name: &str) -> Result<Self, Damaged> {
        let of = |part: &str| Ok::<_, Damaged>(file.numbers(&format!("{name}.{part}"), 1)?[0]);
        let moments = 100.0 * of("ballast_frames")?.abs();
        let loud = of("ballast_rms")?;
        Ok(Self {
            loud: of("scale")?,
            more: of("offset")?,
            moments,
            before: moments * loud * loud,
        })
    }

    fn of(self, rows: &mut [f32], wide: usize) {
        let (mut all, mut moments) = (self.before, self.moments);
        for row in rows.chunks_exact_mut(wide) {
            all += sum(row, |one| one * one) / count(wide);
            moments += 1.0;
            let by = self.loud * (moments / all.max(1e-12)).sqrt() + self.more;
            for one in row {
                *one = (*one * by).clamp(-5.0, 5.0);
            }
        }
    }
}

/// Widens each row, bends it and narrows it again.
#[derive(Debug, Clone)]
struct Forward {
    widens: Through,
    narrows: Through,
}

impl Forward {
    fn read(file: &File, name: &str, wide: usize) -> Result<Self, Damaged> {
        let widens = file.through(&format!("{name}.in_proj"), wide)?;
        let narrows = file.through(&format!("{name}.out_proj"), widens.wide())?;
        if narrows.wide() != wide {
            return Err(format!("its table {name} is of another width").into());
        }
        Ok(Self { widens, narrows })
    }

    fn add(&self, rows: &mut [f32], high: usize) {
        let mut wide = self.widens.of(rows, high);
        shy(&mut wide);
        self.narrows.add(&wide, rows);
    }
}

/// Each channel summed over the moments up to this one: the near ones by weights of their own, all of them by one.
#[derive(Debug, Clone)]
struct Conv {
    gives: Through,
    near: Vec<f32>,
    all: Vec<f32>,
    takes: Through,
}

impl Conv {
    fn read(file: &File, name: &str, wide: usize, reach: usize) -> Result<Self, Damaged> {
        let gives = file.through(&format!("{name}.in_proj"), wide)?;
        let takes = file.through(&format!("{name}.out_proj"), wide)?;
        if gives.wide() != 2 * wide || takes.wide() != wide {
            return Err(format!("its table {name} is of another width").into());
        }
        let near = file.numbers(&format!("{name}.depthwise_conv.weight"), wide * reach)?;
        Ok(Self {
            gives,
            near: turned(&near, reach),
            all: file.numbers(&format!("{name}.weighted_mean.weights"), wide)?,
            takes,
        })
    }

    fn add(&self, rows: &mut [f32], high: usize) {
        let wide = self.all.len();
        let reach = self.near.len() / wide;
        let loud: Vec<f32> = rows.iter().map(|one| 3.0 * one).collect();
        let given = self.gives.of(&loud, high);
        let row = |at: usize| &given[at * 2 * wide..][..wide];
        let (none, mut sums) = (vec![0.0; wide], vec![0.0; wide]);
        let mut out = vec![0.0; high * wide];
        for (at, out) in out.chunks_exact_mut(wide).enumerate() {
            let taps = (reach - 1).saturating_sub(at)..reach;
            let taps =
                taps.map(|tap| (&self.near[tap * wide..][..wide], row(at + tap + 1 - reach)));
            tapped(out, &none, taps);
            let part = 1.0 / count(at + 1);
            let gates = &given[at * 2 * wide + wide..][..wide];
            let more_ = sums.iter_mut().zip(row(at)).zip(&self.all);
            for ((to, ((sum, one), all)), gate) in out.iter_mut().zip(more_).zip(gates) {
                *sum += one;
                *to = more(*sum * part, *all, *to) * sigmoid(*gate);
            }
        }
        shy(&mut out);
        self.takes.add(&out, rows);
    }
}

/// The layer.
#[derive(Debug, Clone)]
pub(super) struct Layer {
    first: Forward,
    look: Look,
    /// Not every stack has them.
    near: Option<(Conv, Forward)>,
    steady: Steady,
    wide: usize,
}

impl Layer {
    pub(super) fn read(file: &File, name: &str, sizes: Sizes) -> Result<Self, Damaged> {
        let Sizes { wide, reach, .. } = sizes;
        let of = |part: &str| format!("{name}.{part}");
        let near = if reach == 0 {
            None
        } else {
            let conv = Conv::read(file, &of("conv_module"), wide, reach)?;
            Some((conv, Forward::read(file, &of("feed_forward2"), wide)?))
        };
        Ok(Self {
            first: Forward::read(file, &of("feed_forward1"), wide)?,
            look: Look::read(file, &of("self_attn"), sizes)?,
            near,
            steady: Steady::read(file, &of("norm"))?,
            wide,
        })
    }

    /// `rows` through the layer, `high` moments; `waves` is what each distance is told as.
    pub(super) fn of(&self, rows: &mut [f32], high: usize, waves: &[f32]) {
        let was = rows.to_vec();
        self.first.add(rows, high);
        self.look.add(rows, &was, high, waves);
        if let Some((conv, second)) = &self.near {
            conv.add(rows, high);
            second.add(rows, high);
        }
        for (one, was) in rows.iter_mut().zip(&was) {
            *one = was + 0.25 * (*one - was);
        }
        self.steady.of(rows, self.wide);
    }
}
