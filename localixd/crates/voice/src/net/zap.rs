//! The newer of the two nets a pack may hold: four stacks beside one row that goes through all of them, each reading so many
//! moments of it at once and adding to it what it made of them. Its makers taught it for the languages that came later.

use localixd_nets::kernels::placed;
use localixd_nets::numbers::{more, rounded, sigmoid};

use super::file::{Damaged, File};
use super::front::{Front, Made};
use super::parts::{Weights, added};

mod layer;
mod look;

use layer::{Layer, Loud, Sizes};
use look::waves;

/// The bend of this net's first look.
fn round(all: &mut [f32]) {
    for one in all {
        *one = 0.25 * rounded(4.0 * *one - 1.0) - 0.08 * *one - 0.078_315_42;
    }
}

/// The bend of its layers: a number by the share of one it is worth.
fn shy(all: &mut [f32]) {
    for one in all {
        *one *= sigmoid(*one);
    }
}

/// Layers over so many moments at once.
#[derive(Debug, Clone)]
struct Stack {
    layers: Vec<Layer>,
    few: usize,
    wide: usize,
    /// Takes that many moments of the row to one of the stack, and the other way what was made of it.
    way: Weights,
    loud: f32,
    /// How much of what came in and of what each layer made goes back.
    shares: Vec<f32>,
}

impl Stack {
    fn read(file: &File, at: usize, row: usize) -> Result<Self, Damaged> {
        let of = |name: &str, least, most| file.setting(&format!("{name}.{at}"), least..=most);
        let sizes = Sizes {
            wide: of("encoder_dim", 4, 4096)?,
            heads: of("num_heads", 1, 64)?,
            ask: of("query_head_dim", 1, 1024)?,
            place: of("pos_head_dim", 1, 1024)?,
            give: of("value_head_dim", 1, 1024)?,
            reach: of("cnn_module_kernel", 0, 255)?,
        };
        let few = of("downsampling_factor", 1, 64)?;
        let stack = format!("encoder.encoders.{at}");
        let count = of("num_encoder_layers", 1, 64)?;
        let layers = (0..count).map(|at| Layer::read(file, &format!("{stack}.layers.{at}"), sizes));
        let way = file.weights(&format!("{stack}.proj.weight"), few * row)?;
        if way.rows() != sizes.wide {
            return Err(format!("its table {stack}.proj.weight is of another width").into());
        }
        Ok(Self {
            layers: layers.collect::<Result<_, _>>()?,
            few,
            wide: sizes.wide,
            way,
            loud: file.numbers(&format!("{stack}.input_scale"), 1)?[0],
            shares: file.numbers(&format!("{stack}.residual_scales"), count + 1)?,
        })
    }

    /// Adds what the stack makes of `rows` to them.
    fn add(&self, rows: &mut [f32], row: usize) {
        let high = rows.len() / (self.few * row);
        let mut now = vec![0.0; high * self.wide];
        self.way.times(rows, &mut now, 0.0);
        let mut back: Vec<f32> = now.iter().map(|one| self.shares[0] * one).collect();
        for one in &mut now {
            *one *= self.loud;
        }
        let waves = waves(high);
        for (layer, share) in self.layers.iter().zip(&self.shares[1..]) {
            layer.of(&mut now, high, &waves);
            for (to, one) in back.iter_mut().zip(&now) {
                *to = more(*share, *one, *to);
            }
        }
        self.way.back(&back, rows);
    }
}

/// The net, from a picture of a sound to what words are looked for in.
#[derive(Debug, Clone)]
pub(crate) struct Zap {
    front: Front,
    stacks: Vec<Stack>,
    /// How wide the row through all stacks is, and how many of them are one as they come out.
    row: usize,
    fewer: usize,
    loud: Loud,
    /// What tells the net which language it hears, a row for each.
    languages: Vec<f32>,
}

impl Zap {
    /// Reads it from a pack.
    pub(crate) fn read(file: &File) -> Result<Self, Damaged> {
        let row = file.setting("encoder_dim.0", 4..=4096)?;
        let count = file.setting("n_stacks", 1..=16)?;
        let stacks = (0..count).map(|at| Stack::read(file, at, row));
        let languages = file.setting("n_langs", 1..=256)?;
        Ok(Self {
            front: Front::read(
                file,
                row,
                Made {
                    sums: [(0, 16), (3, 64), (5, 128)],
                    bends: [round, round],
                    loud: Some(0.15),
                },
            )?,
            stacks: stacks.collect::<Result<_, _>>()?,
            row,
            fewer: file.setting("output_downsampling_factor", 1..=16)?,
            loud: Loud::read(file, "encoder.out_norm")?,
            languages: file.first("lang_embed.weight", languages, row)?,
        })
    }

    /// How wide a row comes out.
    pub(crate) const fn wide(&self) -> usize {
        self.row * self.fewer
    }

    /// A row for each twenty-fifth of a second of `picture`, heard in the language `language`; none of one too short.
    pub(crate) fn of(&self, picture: &[f32], language: usize) -> Vec<f32> {
        if picture.len() < Front::LEAST * super::BINS {
            return Vec::new();
        }
        let mut rows = self.front.of(picture);
        let language = &self.languages[language * self.row..(language + 1) * self.row];
        for row in rows.chunks_exact_mut(self.row) {
            added(row, language);
        }
        // Every stack reads whole moments of its own: the last row stands in for those that are missing.
        let high = rows.len() / self.row;
        let most = self.stacks.iter().map(|stack| stack.few).max().unwrap_or(1);
        let whole = high.next_multiple_of(most.next_multiple_of(self.fewer));
        for _ in high..whole {
            rows.extend_from_within(rows.len() - self.row..);
        }
        for stack in &self.stacks {
            stack.add(&mut rows, self.row);
        }
        rows.truncate(high.div_ceil(self.fewer) * self.wide());
        self.loud.of(&mut rows, self.wide());
        rows
    }
}

/// `rows` through weights and a shift, for the small tables this net has.
fn line(rows: &[f32], weights: &[f32], deep: usize) -> Vec<f32> {
    let (high, wide) = (rows.len() / deep, weights.len() / deep);
    let mut out = vec![0.0; high * wide];
    placed(rows, weights, (&mut out, 0.0), (deep, wide));
    out
}
