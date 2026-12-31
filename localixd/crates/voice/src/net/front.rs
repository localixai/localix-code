//! The first look at the picture of a sound: small squares of it, summed three times over, each time fewer and each of them
//! told in more numbers, until every fiftieth of a second is one row.

use localixd_nets::kernels::placed;

use super::file::{Damaged, File};
use super::parts::{Level, Through, Weights, added, tapped};
use super::spectrum::BINS;

/// Pitches left after the three sums, and the numbers each is told in.
const PITCHES: usize = 19;
const TOLD: usize = 128;
/// The wide look goes over seven moments and seven pitches.
const WIDE: usize = 7;
/// Rows of a result worked out at a time: what they are made from stays near the processor.
const ROWS: usize = 16;

/// Squares of three by three, taken through weights.
#[derive(Debug, Clone)]
struct Squares {
    /// A row for each number that comes out, its weights a place of the square after another.
    weights: Vec<f32>,
    shift: Vec<f32>,
    takes: usize,
    /// How far apart the squares are, in moments and in pitches.
    apart: (usize, usize),
    /// Noughts on either side of the pitches.
    edge: usize,
    bend: Bend,
}

/// What bends every number of a picture, in place.
pub(super) type Bend = fn(&mut [f32]);

/// How the first look of one of the nets is made.
#[derive(Debug, Clone, Copy)]
pub(super) struct Made {
    /// By what names the file has the three sums, and in how many numbers each of the first two tells what it saw.
    pub(super) sums: [(usize, usize); 3],
    /// What follows each of them, and what is in the middle of the wide look.
    pub(super) bends: [Bend; 2],
    /// How loud the rows are as they come out, where they are not brought to one level.
    pub(super) loud: Option<f32>,
}

impl Squares {
    fn read(
        file: &File,
        name: &str,
        (takes, gives): (usize, usize),
        (apart, edge): ((usize, usize), usize),
        bend: Bend,
    ) -> Result<Self, Damaged> {
        let all = file.numbers(&format!("{name}.weight"), gives * takes * 9)?;
        let mut weights = vec![0.0; all.len()];
        // The file has the whole square of one number and then of the next; here all numbers of one place stand together.
        let rows = weights.chunks_exact_mut(9 * takes);
        for (to, from) in rows.zip(all.chunks_exact(9 * takes)) {
            for (at, one) in from.iter().enumerate() {
                to[at % 9 * takes + at / 9] = *one;
            }
        }
        Ok(Self {
            weights,
            shift: file.numbers(&format!("{name}.bias"), gives)?,
            takes,
            apart,
            edge,
            bend,
        })
    }

    /// A picture of `pitches`, each told in `takes` numbers, made one of fewer.
    fn of(&self, picture: &[f32], pitches: usize) -> (Vec<f32>, usize) {
        let (takes, gives) = (self.takes, self.shift.len());
        let high = picture.len() / (pitches * takes);
        let left = (pitches + 2 * self.edge - 3) / self.apart.1 + 1;
        let rows = (high - 3) / self.apart.0 + 1;
        let mut out = vec![0.0; rows * left * gives];
        let mut laid = vec![0.0; ROWS * left * 9 * takes];
        for (block, out) in out.chunks_mut(ROWS * left * gives).enumerate() {
            let squares = laid.chunks_exact_mut(9 * takes);
            for (at, square) in squares.enumerate().take(out.len() / gives) {
                let moment = (block * ROWS + at / left) * self.apart.0;
                let pitch = at % left * self.apart.1;
                for (place, to) in square.chunks_exact_mut(takes).enumerate() {
                    let pitch = (pitch + place % 3).checked_sub(self.edge);
                    let pitch = pitch.filter(|pitch| *pitch < pitches);
                    let from = pitch.map(|pitch| ((moment + place / 3) * pitches + pitch) * takes);
                    match from {
                        Some(from) => to.copy_from_slice(&picture[from..from + takes]),
                        None => to.fill(0.0),
                    }
                }
            }
            let squares = &laid[..out.len() / gives * 9 * takes];
            placed(squares, &self.weights, (&mut *out, 0.0), (9 * takes, gives));
            for row in out.chunks_exact_mut(gives) {
                added(row, &self.shift);
            }
            (self.bend)(out);
        }
        (out, left)
    }
}

/// The whole of the first look.
#[derive(Debug, Clone)]
pub(super) struct Front {
    squares: [Squares; 3],
    /// Over every number by itself, a row of weights for each of seven by seven places.
    wide: (Vec<f32>, Vec<f32>),
    widens: Through,
    narrows: Through,
    out: Through,
    bend: Bend,
    level: Result<Level, f32>,
}

impl Front {
    pub(super) fn read(file: &File, wide: usize, made: Made) -> Result<Self, Damaged> {
        let Made {
            sums: [first, second, (third, _)],
            bends: [near, far],
            loud,
        } = made;
        let squares = |at: usize, sides, how| {
            Squares::read(file, &format!("encoder_embed.conv.{at}"), sides, how, near)
        };
        let name = "encoder_embed.convnext";
        let look = file.numbers(&format!("{name}.depthwise_conv.weight"), TOLD * WIDE * WIDE)?;
        let widens = file.through(&format!("{name}.pointwise_conv1"), TOLD)?;
        let row = PITCHES * TOLD;
        let table = file.numbers("encoder_embed.out.weight", wide * row)?;
        let mut all = vec![0.0; table.len()];
        for (to, from) in all.chunks_exact_mut(row).zip(table.chunks_exact(row)) {
            for (at, one) in from.iter().enumerate() {
                to[at % PITCHES * TOLD + at / PITCHES] = *one;
            }
        }
        Ok(Self {
            squares: [
                squares(first.0, (1, first.1), ((1, 1), 1))?,
                squares(second.0, (first.1, second.1), ((2, 2), 0))?,
                squares(third, (second.1, TOLD), ((1, 2), 0))?,
            ],
            wide: (
                super::parts::turned(&look, WIDE * WIDE),
                file.numbers(&format!("{name}.depthwise_conv.bias"), TOLD)?,
            ),
            narrows: file.through(&format!("{name}.pointwise_conv2"), widens.wide())?,
            widens,
            out: Through {
                weights: Weights::Real { all, long: row },
                shift: file.numbers("encoder_embed.out.bias", wide)?,
            },
            bend: far,
            level: match loud {
                Some(loud) => Err(loud),
                None => Ok(Level::read(file, "encoder_embed.out_norm", wide)?),
            },
        })
    }

    /// The least moments a picture can be read in.
    pub(super) const LEAST: usize = 9;

    /// A row for every second moment of `picture`, which has [`Front::LEAST`] at least.
    pub(super) fn of(&self, picture: &[f32]) -> Vec<f32> {
        let mut now = (Vec::new(), BINS);
        for (at, squares) in self.squares.iter().enumerate() {
            now = squares.of(if at == 0 { picture } else { &now.0 }, now.1);
        }
        let mut rows = now.0;
        let high = rows.len() / (PITCHES * TOLD);
        let mut out = vec![0.0; high * self.out.wide()];
        // Each block's sums are taken from what the rows were, so they are added once all are worked out.
        let mut more = Vec::with_capacity(rows.len());
        for from in (0..high).step_by(ROWS) {
            more.extend(self.looked(&rows, from..high.min(from + ROWS), high));
        }
        added(&mut rows, &more);
        let row = PITCHES * TOLD;
        let blocks = out.chunks_mut(ROWS * self.out.wide());
        for (out, rows) in blocks.zip(rows.chunks(ROWS * row)) {
            out.copy_from_slice(&self.out.of(rows, rows.len() / row));
        }
        match &self.level {
            Ok(level) => level.of(&mut out),
            Err(loud) => out.iter_mut().for_each(|one| *one *= loud),
        }
        out
    }

    /// What the wide look adds to the rows of `at`.
    fn looked(&self, rows: &[f32], at: std::ops::Range<usize>, high: usize) -> Vec<f32> {
        let row = PITCHES * TOLD;
        let mut sums = vec![0.0; at.len() * row];
        let reach = WIDE / 2;
        for (place, out) in sums.as_chunks_mut::<TOLD>().0.iter_mut().enumerate() {
            let (moment, pitch) = (at.start + place / PITCHES, place % PITCHES);
            let moments = reach.saturating_sub(moment)..WIDE.min(high + reach - moment);
            let pitches = reach.saturating_sub(pitch)..WIDE.min(PITCHES + reach - pitch);
            let taps = moments.flat_map(|a| pitches.clone().map(move |b| (a, b)));
            let taps = taps.map(|(a, b)| {
                let from = ((moment + a - reach) * PITCHES + pitch + b - reach) * TOLD;
                let weights = (a * WIDE + b) * TOLD;
                (
                    &self.wide.0[weights..weights + TOLD],
                    &rows[from..from + TOLD],
                )
            });
            tapped(out, &self.wide.1, taps);
        }
        let places = at.len() * PITCHES;
        let mut wide = self.widens.of(&sums, places);
        (self.bend)(&mut wide);
        self.narrows.of(&wide, places)
    }
}
