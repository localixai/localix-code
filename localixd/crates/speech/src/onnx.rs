//! Reads a net from its file: what is computed from what, and the numbers it was taught. Only the fields it needs of the
//! format (protocol buffers) are looked at.
mod bytes;
mod pack;

use bytes::Stream;
pub use pack::{Bits, pack};

use crate::fault::Unspoken;
use std::collections::HashMap;
use std::io::BufRead;

use crate::tensor::{Tensor, counted};
use localixd_nets::numbers::half;
use localixd_nets::wire::{Field, Fields, Torn, fours};

/// What a step is told beside its inputs.
#[derive(Debug, Clone)]
pub(crate) enum Told {
    /// A real number.
    Real(f32),
    /// A whole one.
    Whole(i64),
    /// Several.
    Wholes(Vec<i64>),
    /// A word.
    Word(String),
    /// Numbers.
    Numbers(Tensor),
}

/// One step of a net.
#[derive(Debug, Default)]
pub(crate) struct Step {
    /// What it does, by the format's name.
    pub(crate) does: String,
    /// Whose numbers it takes; an empty name, that one was left out.
    pub(crate) takes: Vec<String>,
    /// What it gives them on as.
    pub(crate) gives: Vec<String>,
    /// What else it is told.
    pub(crate) told: HashMap<String, Told>,
}

/// Whole numbers of a few bits each, in rows.
#[derive(Debug)]
pub(crate) struct Packed {
    pub(crate) dims: Vec<usize>,
    pub(crate) all: Vec<i8>,
}

/// A net as its file says it.
#[derive(Debug, Default)]
pub(crate) struct File {
    /// In the order they are done.
    pub(crate) steps: Vec<Step>,
    /// The numbers it was taught, by name.
    pub(crate) taught: HashMap<String, Tensor>,
    /// Those kept in a few bits, by name (`net/packed.rs`).
    pub(crate) packed: HashMap<String, Packed>,
    /// The names of what comes out.
    pub(crate) out: Vec<String>,
}

fn word(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

/// A repeated number is written one by one or all together.
fn gather(into: &mut Vec<i64>, field: &Field) -> Result<(), Unspoken> {
    match field {
        Field::Number(one) => into.push(one.cast_signed()),
        Field::Bytes(all) => {
            let mut all = Fields(all);
            while !all.0.is_empty() {
                into.push(all.number()?.cast_signed());
            }
        }
        Field::Four(_) => return Err(Torn::Unknown.into()),
    }
    Ok(())
}

/// Numbers as they are kept.
enum Kept {
    Plain(Tensor),
    Few(Packed),
}

/// The whole numbers of a kind that is kept in a few bits; none, it is another.
fn few(kind: u64, raw: &[u8], many: usize) -> Option<Vec<i8>> {
    match kind {
        3 => Some(raw.iter().map(|&is| is.cast_signed()).collect()),
        // Two to a byte, the lower half first; of an odd number the last half is nobody's.
        22 => {
            let twos = raw.iter().flat_map(|&two| [two << 4, two]);
            Some(twos.map(|is| is.cast_signed() >> 4).take(many).collect())
        }
        _ => None,
    }
}

/// What is wrong with a table whose numbers are not as many as its sides say.
const OTHERS: &str = "other numbers than its shape has";

fn numbers(bytes: &[u8]) -> Result<(String, Kept), Unspoken> {
    let mut fields = Fields(bytes);
    let (mut dims, mut kind, mut name) = (Vec::new(), 0, String::new());
    let (mut raw, mut reals, mut wholes) = (None, Vec::new(), Vec::new());
    while let Some(field) = fields.field()? {
        match field {
            (1, field) => gather(&mut dims, &field)?,
            (2, Field::Number(is)) => kind = is,
            (4, Field::Four(one)) => reals.push(f32::from_le_bytes(one)),
            (4, Field::Bytes(all)) => reals.extend(fours(all)),
            (5 | 7, field) => gather(&mut wholes, &field)?,
            (8, Field::Bytes(is)) => name = word(is),
            (9, Field::Bytes(is)) => raw = Some(is),
            _ => {}
        }
    }
    let dims: Vec<usize> = dims
        .into_iter()
        .map(|side| {
            usize::try_from(side).map_err(|_negative| "a side of the net's numbers is negative")
        })
        .collect::<Result<_, _>>()?;
    let raw = raw.unwrap_or_default();
    let many = counted(&dims)?;
    let few = few(kind, raw, many);
    if let Some(all) = few {
        return if all.len() == many {
            Ok((name, Kept::Few(Packed { dims, all })))
        } else {
            Err(Unspoken::from(OTHERS).of(&name))
        };
    }
    let tensor = match kind {
        1 => {
            reals.extend(fours(raw));
            Tensor::real(dims, reals)
        }
        6 => {
            wholes.extend(
                raw.as_chunks()
                    .0
                    .iter()
                    .map(|four| i64::from(i32::from_le_bytes(*four))),
            );
            Tensor::whole(dims, wholes)
        }
        7 => {
            wholes.extend(
                raw.as_chunks()
                    .0
                    .iter()
                    .map(|eight| i64::from_le_bytes(*eight)),
            );
            Tensor::whole(dims, wholes)
        }
        9 => {
            wholes.extend(raw.iter().map(|&is| i64::from(is)));
            Tensor::whole(dims, wholes)
        }
        10 => {
            let twos = raw.as_chunks().0.iter();
            reals.extend(twos.map(|two| half(u16::from_le_bytes(*two))));
            Tensor::real(dims, reals)
        }
        other => {
            return Err(Unspoken::read(format!(
                "numbers of kind {other} are not known"
            )));
        }
    };
    let there = match &tensor.data {
        crate::tensor::Data::Real(all) => all.len(),
        crate::tensor::Data::Whole(all) => all.len(),
    };
    if there != many {
        return Err(Unspoken::from(OTHERS).of(&name));
    }
    Ok((name, Kept::Plain(tensor)))
}

fn told(bytes: &[u8]) -> Result<(String, Told), Unspoken> {
    let mut fields = Fields(bytes);
    let (mut name, mut kind, mut wholes) = (String::new(), 0, Vec::new());
    let mut one = None;
    while let Some(field) = fields.field()? {
        match field {
            (1, Field::Bytes(is)) => name = word(is),
            (2, Field::Four(is)) => one = Some(Told::Real(f32::from_le_bytes(is))),
            (3, Field::Number(is)) => one = Some(Told::Whole(is.cast_signed())),
            (4, Field::Bytes(is)) => one = Some(Told::Word(word(is))),
            (5, Field::Bytes(is)) => {
                let Kept::Plain(is) = numbers(is)?.1 else {
                    return Err("a step is told packed numbers".into());
                };
                one = Some(Told::Numbers(is));
            }
            (8, field) => gather(&mut wholes, &field)?,
            (20, Field::Number(is)) => kind = is,
            _ => {}
        }
    }
    // A zero may be left out of the file: what kind it is says what it was.
    let is = match (one, kind) {
        (_, 7) => Told::Wholes(wholes),
        (Some(is), _) => is,
        (None, 1) => Told::Real(0.0),
        (None, _) => Told::Whole(0),
    };
    Ok((name, is))
}

fn step(bytes: &[u8]) -> Result<Step, Unspoken> {
    let mut fields = Fields(bytes);
    let mut step = Step::default();
    while let Some(field) = fields.field()? {
        match field {
            (1, Field::Bytes(is)) => step.takes.push(word(is)),
            (2, Field::Bytes(is)) => step.gives.push(word(is)),
            (4, Field::Bytes(is)) => step.does = word(is),
            (5, Field::Bytes(is)) => {
                let (name, is) = told(is)?;
                step.told.insert(name, is);
            }
            _ => {}
        }
    }
    Ok(step)
}

fn named(bytes: &[u8]) -> Result<String, Unspoken> {
    let mut fields = Fields(bytes);
    while let Some(field) = fields.field()? {
        if let (1, Field::Bytes(is)) = field {
            return Ok(word(is));
        }
    }
    Err("something of the net has no name".into())
}

/// Reads a net.
///
/// # Errors
/// When the file is damaged, or holds numbers of a kind not known here.
pub(crate) fn read(from: impl BufRead) -> Result<File, Unspoken> {
    let mut model = Stream::new(from);
    let mut file = File::default();
    while let Some((what, long, _)) = model.next()? {
        if what != 7 {
            model.take(long)?;
            continue;
        }
        let mut left = long;
        while left > 0 {
            let (what, long, said) = model.next()?.ok_or(Torn::Short)?;
            left = left
                .checked_sub(long.saturating_add(said))
                .ok_or(Torn::Short)?;
            let is = model.take(long)?;
            match what {
                1 => file.steps.push(step(is)?),
                5 => match numbers(is)? {
                    (name, Kept::Plain(is)) => drop(file.taught.insert(name, is)),
                    (name, Kept::Few(is)) => drop(file.packed.insert(name, is)),
                },
                12 => file.out.push(named(is)?),
                _ => {}
            }
        }
    }
    Ok(file)
}
