//! The older of the two nets a pack may hold: six stacks of layers, the middle ones over fewer and wider rows, so that what is
//! far in a sound is near there. Each stack keeps a share of what came into it.

use localixd_nets::numbers::shares;

use super::attention::distances;
use super::file::{Damaged, File};
use super::front::{Front, Made};
use super::layer::{Layer, Sizes};
use super::parts::{added, far, fewer, mixed, near, widened};

/// Layers over one count of rows.
#[derive(Debug, Clone)]
struct Stack {
    layers: Vec<Layer>,
    wide: usize,
    /// In how many numbers a distance is told.
    near: usize,
    /// So many rows are one here, by these shares; a single one, they are as they came.
    fewer: Vec<f32>,
    /// How much of what is new is kept, where the rows were made fewer.
    keeps: Vec<f32>,
}

impl Stack {
    fn read(file: &File, at: usize) -> Result<Self, Damaged> {
        let of = |name: &str, most| file.setting(&format!("{name}.{at}"), 1..=most);
        let sizes = Sizes {
            wide: of("encoder_dim", 4096)?,
            heads: of("num_heads", 64)?,
            ask: of("query_head_dim", 1024)?,
            place: of("pos_head_dim", 1024)?,
            near: file.setting("pos_dim", 2..=1024)?,
            reach: of("cnn_module_kernel", 255)?,
        };
        let few = of("downsampling_factor", 64)?;
        let stack = format!("encoder.encoders.{at}");
        let inner = if few == 1 { "" } else { ".encoder" };
        let layers = (0..of("num_encoder_layers", 64)?)
            .map(|layer| Layer::read(file, &format!("{stack}{inner}.layers.{layer}"), sizes));
        let (mut fewer, mut keeps) = (vec![0.0], Vec::new());
        if few > 1 {
            fewer = file.numbers(&format!("{stack}.downsample.bias"), few)?;
            keeps = file.numbers(&format!("{stack}.out_combiner.bypass_scale"), sizes.wide)?;
        }
        shares(&mut fewer);
        Ok(Self {
            layers: layers.collect::<Result<_, _>>()?,
            wide: sizes.wide,
            near: sizes.near,
            fewer,
            keeps,
        })
    }

    fn of(&self, rows: &[f32]) -> Vec<f32> {
        let few = self.fewer.len();
        let mut now = if few == 1 {
            rows.to_vec()
        } else {
            fewer(rows, self.wide, &self.fewer)
        };
        let high = now.len() / self.wide;
        let apart = distances(high, self.near);
        for layer in &self.layers {
            layer.of(&mut now, high, &apart);
        }
        if few == 1 {
            return now;
        }
        let mut out = vec![0.0; rows.len()];
        let blocks = out.chunks_mut(few * self.wide);
        for (out, row) in blocks.zip(now.chunks_exact(self.wide)) {
            for out in out.chunks_exact_mut(self.wide) {
                out.copy_from_slice(row);
            }
        }
        mixed(&mut out, rows, &self.keeps);
        out
    }
}

/// The net, from a picture of a sound to what words are looked for in.
#[derive(Debug, Clone)]
pub(crate) struct Zip {
    front: Front,
    stacks: Vec<Stack>,
    /// Two rows are one as they come out, by these shares.
    fewer: Vec<f32>,
    /// What tells the net which language it hears, a row for each.
    languages: Vec<f32>,
}

impl Zip {
    /// Reads it from a pack.
    pub(crate) fn read(file: &File) -> Result<Self, Damaged> {
        let count = file.setting("n_stacks", 1..=16)?;
        let stacks = (0..count).map(|at| Stack::read(file, at));
        let stacks = stacks.collect::<Result<Vec<_>, _>>()?;
        let first = stacks.first().map_or(0, |stack| stack.wide);
        let mut fewer = file.numbers("encoder.downsample_output.bias", 2)?;
        shares(&mut fewer);
        let languages = file.setting("n_langs", 1..=256)?;
        Ok(Self {
            front: Front::read(
                file,
                first,
                Made {
                    sums: [(0, 8), (4, 32), (7, 128)],
                    bends: [near, far],
                    loud: None,
                },
            )?,
            stacks,
            fewer,
            languages: file.first("lang_embed.weight", languages, first)?,
        })
    }

    /// How wide a row comes out.
    pub(crate) fn wide(&self) -> usize {
        self.stacks
            .iter()
            .map(|stack| stack.wide)
            .max()
            .unwrap_or(0)
    }

    /// A row for each twenty-fifth of a second of `picture`, heard in the language `language`; none of one too short.
    pub(crate) fn of(&self, picture: &[f32], language: usize) -> Vec<f32> {
        if picture.len() < Front::LEAST * super::BINS {
            return Vec::new();
        }
        let mut now = self.front.of(picture);
        let mut wide = self.stacks.first().map_or(1, |stack| stack.wide);
        let language = &self.languages[language * wide..(language + 1) * wide];
        for row in now.chunks_exact_mut(wide) {
            added(row, language);
        }
        // What comes out is the last stack's, and past its width what the last of the wider ones made of the places there.
        let out_wide = self.wide();
        let mut out = vec![0.0; now.len() / wide * out_wide];
        for stack in &self.stacks {
            now = stack.of(&widened(now, wide, stack.wide));
            wide = stack.wide;
            for (out, row) in out.chunks_exact_mut(out_wide).zip(now.chunks_exact(wide)) {
                out[..wide].copy_from_slice(row);
            }
        }
        fewer(&out, out_wide, &self.fewer)
    }
}
