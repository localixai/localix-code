//! One layer of the older net: a sound looks at itself, near and far, three times over, and a share of what it was is kept.

use super::attention::{Attention, Gated, Gathers};
use super::conv::Conv;
use super::file::{Damaged, File};
use super::parts::{Level, Through, far, mixed};

/// How large the parts of a layer are.
#[derive(Debug, Clone, Copy)]
pub(super) struct Sizes {
    pub(super) wide: usize,
    pub(super) heads: usize,
    pub(super) ask: usize,
    pub(super) place: usize,
    /// In how many numbers a distance is told.
    pub(super) near: usize,
    /// Over how many moments a sum goes.
    pub(super) reach: usize,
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
        far(&mut wide);
        self.narrows.add(&wide, rows);
    }
}

/// The layer.
#[derive(Debug, Clone)]
pub(super) struct Layer {
    attention: Attention,
    gated: Gated,
    gathers: [Gathers; 2],
    convs: [Conv; 2],
    forwards: [Forward; 3],
    level: Level,
    /// How much of what is new is kept, half way and at the end.
    keeps: [Vec<f32>; 2],
}

impl Layer {
    pub(super) fn read(file: &File, name: &str, sizes: Sizes) -> Result<Self, Damaged> {
        let Sizes {
            wide, heads, reach, ..
        } = sizes;
        let asks = (heads, sizes.ask, sizes.place, sizes.near);
        let of = |part: &str| format!("{name}.{part}");
        Ok(Self {
            attention: Attention::read(file, &of("self_attn_weights"), wide, asks)?,
            gated: Gated::read(file, &of("nonlin_attention"), wide)?,
            gathers: [
                Gathers::read(file, &of("self_attn1"), wide, heads)?,
                Gathers::read(file, &of("self_attn2"), wide, heads)?,
            ],
            convs: [
                Conv::read(file, &of("conv_module1"), wide, reach)?,
                Conv::read(file, &of("conv_module2"), wide, reach)?,
            ],
            forwards: [
                Forward::read(file, &of("feed_forward1"), wide)?,
                Forward::read(file, &of("feed_forward2"), wide)?,
                Forward::read(file, &of("feed_forward3"), wide)?,
            ],
            level: Level::read(file, &of("norm"), wide)?,
            keeps: [
                file.numbers(&of("bypass_mid.bypass_scale"), wide)?,
                file.numbers(&of("bypass.bypass_scale"), wide)?,
            ],
        })
    }

    /// `rows` through the layer, `high` moments; `apart` is what each distance is told as.
    pub(super) fn of(&self, rows: &mut [f32], high: usize, apart: &[f32]) {
        let was = rows.to_vec();
        let attention = self.attention.of(rows, high, apart);
        self.forwards[0].add(rows, high);
        self.gated.add(rows, high, &attention);
        self.gathers[0].add(rows, high, &attention);
        self.convs[0].add(rows, high);
        self.forwards[1].add(rows, high);
        mixed(rows, &was, &self.keeps[0]);
        self.gathers[1].add(rows, high, &attention);
        self.convs[1].add(rows, high);
        self.forwards[2].add(rows, high);
        self.level.of(rows);
        mixed(rows, &was, &self.keeps[1]);
    }
}
