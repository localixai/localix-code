//! Whether somebody speaks, told for each thirty-second of a second by a small net that hears sound as it comes: how much there
//! is of each pitch, four sums over neighbours, and what it remembers of the sound before.

use localixd_nets::kernels::placed;
use localixd_nets::numbers::{sigmoid, sum, tanh};
use localixd_nets::wire::{Field, Fields, Torn, fours};

use crate::net::Damaged;

/// Samples heard at a time.
pub(crate) const CHUNK: usize = 512;
/// Samples of the sound before that are heard again.
const BEFORE: usize = 64;
/// Samples one look at the pitches is over, and from one look to the next.
const LOOK: usize = 256;
const STEP: usize = LOOK / 2;
/// How many looks a chunk has, and how many pitches a look.
const LOOKS: usize = (BEFORE + CHUNK + BEFORE - LOOK) / STEP + 1;
const PITCHES: usize = LOOK / 2 + 1;
/// How much is remembered.
const HELD: usize = 128;

/// A sum over each moment and the two beside it.
#[derive(Debug, Clone)]
struct Near {
    weights: Vec<f32>,
    shift: Vec<f32>,
    /// From one moment to the next that is kept.
    step: usize,
}

/// The net.
#[derive(Debug, Clone)]
pub(crate) struct Pauses {
    /// Each pitch as a wave to hold a sound against, and then each again a quarter turned.
    waves: Vec<f32>,
    sums: [Near; 4],
    /// What the four gates of the memory make of a moment, and of what was told before it.
    gates: [Vec<f32>; 2],
    shift: Vec<f32>,
    out: Vec<f32>,
    least: f32,
}

/// What the net remembers of one voice.
#[derive(Debug, Clone)]
pub(crate) struct Heard {
    told: Vec<f32>,
    held: Vec<f32>,
    before: [f32; BEFORE],
}

impl Default for Heard {
    fn default() -> Self {
        Self {
            told: vec![0.0; HELD],
            held: vec![0.0; HELD],
            before: [0.0; BEFORE],
        }
    }
}

/// A table of a net in the common format: its name and its numbers.
type Table<'a> = (&'a [u8], Vec<f32>);

/// Reads a table.
fn table(piece: &[u8]) -> Result<Table<'_>, Torn> {
    let (mut fields, mut name, mut all) = (Fields(piece), &[][..], Vec::new());
    while let Some(field) = fields.field()? {
        match field {
            (8, Field::Bytes(is)) => name = is,
            (4 | 9, Field::Bytes(is)) => all.extend(fours(is)),
            _ => {}
        }
    }
    Ok((name, all))
}

/// Every table in the file `bytes`: it has a net for each of two rates of sound, each inside a step that chooses between them.
fn tables(bytes: &[u8]) -> Result<Vec<Table<'_>>, Torn> {
    /// A net's own steps and tables, what a step is told, and the net it is told.
    const STEP: u64 = 1;
    const TABLE: u64 = 5;
    const TOLD: u64 = 5;
    const NET: u64 = 6;
    let (mut nets, mut all) = (inside(&[bytes], 7)?, Vec::new());
    while !nets.is_empty() {
        for piece in inside(&nets, TABLE)? {
            all.push(table(piece)?);
        }
        nets = inside(&inside(&inside(&nets, STEP)?, TOLD)?, NET)?;
    }
    Ok(all)
}

/// The fields `number` of all of `pieces`.
fn inside<'a>(pieces: &[&'a [u8]], number: u64) -> Result<Vec<&'a [u8]>, Torn> {
    let mut all = Vec::new();
    for piece in pieces {
        let mut fields = Fields(piece);
        while let Some((is, field)) = fields.field()? {
            if let Field::Bytes(field) = field
                && is == number
            {
                all.push(field);
            }
        }
    }
    Ok(all)
}

impl Pauses {
    /// Reads the net from its makers' file, the half of it that hears sixteen thousand samples a second.
    pub(crate) fn read(bytes: &[u8]) -> Result<Self, Damaged> {
        let tables = tables(bytes).map_err(|error| error.to_string())?;
        let of = |name: &str, count: usize| -> Result<Vec<f32>, Damaged> {
            let whole = format!("16k/{name}");
            let table = tables.iter().find(|(name, _)| *name == whole.as_bytes());
            let table = table.filter(|(_, all)| all.len() == count);
            Ok(table
                .ok_or_else(|| format!("what tells pauses has no table {name}"))?
                .1
                .clone())
        };
        let near = |at: usize, (takes, gives, step): (usize, usize, usize)| -> Result<_, Damaged> {
            Ok(Near {
                weights: of(
                    &format!("encoder.{at}.reparam_conv.weight"),
                    gives * takes * 3,
                )?,
                shift: of(&format!("encoder.{at}.reparam_conv.bias"), gives)?,
                step,
            })
        };
        let mut shift = of("decoder.rnn.bias_ih", 4 * HELD)?;
        let more = of("decoder.rnn.bias_hh", 4 * HELD)?;
        shift
            .iter_mut()
            .zip(more)
            .for_each(|(to, more)| *to += more);
        Ok(Self {
            waves: of("stft.forward_basis_buffer", 2 * PITCHES * LOOK)?,
            sums: [
                near(0, (PITCHES, 128, 1))?,
                near(1, (128, 64, 2))?,
                near(2, (64, 64, 2))?,
                near(3, (64, HELD, 1))?,
            ],
            gates: [
                of("decoder.rnn.weight_ih", 4 * HELD * HELD)?,
                of("decoder.rnn.weight_hh", 4 * HELD * HELD)?,
            ],
            shift,
            out: of("decoder.decoder.2.weight", HELD)?,
            least: of("decoder.decoder.2.bias", 1)?[0],
        })
    }

    /// How likely the next chunk of a voice is speech.
    pub(crate) fn speech(&self, heard: &mut Heard, chunk: &[f32; CHUNK]) -> f32 {
        let mut sound = [0.0; BEFORE + CHUNK + BEFORE];
        sound[..BEFORE].copy_from_slice(&heard.before);
        sound[BEFORE..BEFORE + CHUNK].copy_from_slice(chunk);
        // What comes after is not here yet: the end is heard backwards.
        for at in 0..BEFORE {
            sound[BEFORE + CHUNK + at] = sound[BEFORE + CHUNK - 2 - at];
        }
        heard.before.copy_from_slice(&chunk[CHUNK - BEFORE..]);
        let mut looks = Vec::with_capacity(LOOKS * LOOK);
        for at in 0..LOOKS {
            looks.extend_from_slice(&sound[at * STEP..at * STEP + LOOK]);
        }
        let mut both = vec![0.0; LOOKS * 2 * PITCHES];
        placed(&looks, &self.waves, (&mut both, 0.0), (LOOK, 2 * PITCHES));
        let mut now = Vec::with_capacity(LOOKS * PITCHES);
        for both in both.as_chunks::<{ 2 * PITCHES }>().0 {
            let (even, odd) = both.split_at(PITCHES);
            now.extend(
                even.iter()
                    .zip(odd)
                    .map(|(even, odd)| (even * even + odd * odd).sqrt()),
            );
        }
        for near in &self.sums {
            now = near.of(&now);
        }
        self.remember(heard, &now);
        let told = heard.told.iter().zip(&self.out);
        let told: Vec<f32> = told.map(|(told, weight)| told.max(0.0) * weight).collect();
        sigmoid(sum(&told, |one| one) + self.least)
    }

    /// Lets a moment into what is remembered of the voice.
    fn remember(&self, heard: &mut Heard, now: &[f32]) {
        let mut gates = self.shift.clone();
        placed(now, &self.gates[0], (&mut gates, 1.0), (HELD, 4 * HELD));
        placed(
            &heard.told,
            &self.gates[1],
            (&mut gates, 1.0),
            (HELD, 4 * HELD),
        );
        for (at, (told, held)) in heard.told.iter_mut().zip(&mut heard.held).enumerate() {
            let [lets_in, keeps, new, lets_out] = [0, 1, 2, 3].map(|gate| gates[gate * HELD + at]);
            *held = sigmoid(keeps) * *held + sigmoid(lets_in) * tanh(new);
            *told = sigmoid(lets_out) * tanh(*held);
        }
    }
}

impl Near {
    fn of(&self, rows: &[f32]) -> Vec<f32> {
        let gives = self.shift.len();
        let takes = self.weights.len() / (3 * gives);
        let high = rows.len() / takes;
        let left = (high - 1) / self.step + 1;
        let mut laid = vec![0.0; left * 3 * takes];
        for (at, laid) in laid.chunks_exact_mut(3 * takes).enumerate() {
            for tap in 0..3 {
                // Before the first moment and after the last there is nothing.
                let from = (at * self.step + tap)
                    .checked_sub(1)
                    .filter(|from| *from < high);
                let Some(from) = from else {
                    continue;
                };
                for (place, one) in rows[from * takes..(from + 1) * takes].iter().enumerate() {
                    laid[place * 3 + tap] = *one;
                }
            }
        }
        let mut out = self.shift.repeat(left);
        placed(&laid, &self.weights, (&mut out, 1.0), (3 * takes, gives));
        for one in &mut out {
            *one = one.max(0.0);
        }
        out
    }
}
