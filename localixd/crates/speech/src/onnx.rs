//! Reads a net from its file: what is computed from what, and the numbers it was taught. Only the fields it needs of the
//! format (protocol buffers) are looked at.
use crate::fault::Unspoken;
use std::collections::HashMap;
use std::io::{BufRead, Read as _};

use crate::tensor::Tensor;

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

/// A net as its file says it.
#[derive(Debug, Default)]
pub(crate) struct File {
    /// In the order they are done.
    pub(crate) steps: Vec<Step>,
    /// The numbers it was taught, by name.
    pub(crate) taught: HashMap<String, Tensor>,
    /// The names of what comes out.
    pub(crate) out: Vec<String>,
}

enum Field<'a> {
    Number(u64),
    Bytes(&'a [u8]),
    Four([u8; 4]),
}

struct Fields<'a>(&'a [u8]);

const SHORT: &str = "the net's file ends too early";

impl<'a> Fields<'a> {
    fn number(&mut self) -> Result<u64, Unspoken> {
        let mut out = 0;
        for at in 0..10 {
            let (&byte, rest) = self.0.split_first().ok_or(SHORT)?;
            self.0 = rest;
            out |= u64::from(byte & 127) << (7 * at);
            if byte < 128 {
                return Ok(out);
            }
        }
        Err("a number of the net's file never ends".into())
    }

    fn bytes(&mut self, count: usize) -> Result<&'a [u8], Unspoken> {
        let (now, rest) = self.0.split_at_checked(count).ok_or(SHORT)?;
        self.0 = rest;
        Ok(now)
    }

    fn next(&mut self) -> Result<Option<(u64, Field<'a>)>, Unspoken> {
        if self.0.is_empty() {
            return Ok(None);
        }
        let key = self.number()?;
        let field = match key & 7 {
            0 => Field::Number(self.number()?),
            1 => Field::Bytes(self.bytes(8)?),
            2 => {
                let count =
                    usize::try_from(self.number()?).map_err(|why| format!("{SHORT}: {why}"))?;
                Field::Bytes(self.bytes(count)?)
            }
            5 => Field::Four(
                self.bytes(4)?
                    .try_into()
                    .map_err(|why| format!("{SHORT}: {why}"))?,
            ),
            _ => return Err("the net's file is damaged".into()),
        };
        Ok(Some((key >> 3, field)))
    }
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
        Field::Four(_) => return Err("the net's file is damaged".into()),
    }
    Ok(())
}

fn numbers(bytes: &[u8]) -> Result<(String, Tensor), Unspoken> {
    let mut fields = Fields(bytes);
    let (mut dims, mut kind, mut name) = (Vec::new(), 0, String::new());
    let (mut raw, mut reals, mut wholes) = (None, Vec::new(), Vec::new());
    while let Some(field) = fields.next()? {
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
            usize::try_from(side)
                .map_err(|why| format!("a side of the net's numbers is negative: {why}"))
        })
        .collect::<Result<_, _>>()?;
    let raw = raw.unwrap_or_default();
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
        other => return Err(format!("numbers of kind {other} are not known").into()),
    };
    let there = match &tensor.data {
        crate::tensor::Data::Real(all) => all.len(),
        crate::tensor::Data::Whole(all) => all.len(),
    };
    if there != tensor.count() {
        return Err(format!("{name} has {there} numbers for {:?}", tensor.dims).into());
    }
    Ok((name, tensor))
}

fn fours(raw: &[u8]) -> impl Iterator<Item = f32> {
    raw.as_chunks()
        .0
        .iter()
        .map(|four| f32::from_le_bytes(*four))
}

fn told(bytes: &[u8]) -> Result<(String, Told), Unspoken> {
    let mut fields = Fields(bytes);
    let (mut name, mut kind, mut wholes) = (String::new(), 0, Vec::new());
    let mut one = None;
    while let Some(field) = fields.next()? {
        match field {
            (1, Field::Bytes(is)) => name = word(is),
            (2, Field::Four(is)) => one = Some(Told::Real(f32::from_le_bytes(is))),
            (3, Field::Number(is)) => one = Some(Told::Whole(is.cast_signed())),
            (4, Field::Bytes(is)) => one = Some(Told::Word(word(is))),
            (5, Field::Bytes(is)) => one = Some(Told::Numbers(numbers(is)?.1)),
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
    while let Some(field) = fields.next()? {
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
    while let Some(field) = fields.next()? {
        if let (1, Field::Bytes(is)) = field {
            return Ok(word(is));
        }
    }
    Err("something of the net has no name".into())
}

/// A file read a field at a time: no more of it is held than one field, the most of which are a few megabytes.
struct Stream<R> {
    from: R,
    /// The field read last.
    field: Vec<u8>,
}

impl<R: BufRead> Stream<R> {
    /// The next number, and how many bytes it took; none where the file ends.
    fn number(&mut self) -> Result<Option<(u64, u64)>, Unspoken> {
        let (mut out, mut took) = (0, 0);
        loop {
            let mut byte = [0];
            if self.from.read(&mut byte).map_err(|why| unread(&why))? == 0 {
                return if took == 0 {
                    Ok(None)
                } else {
                    Err(SHORT.into())
                };
            }
            if took == 10 {
                return Err("a number of the net's file never ends".into());
            }
            out |= u64::from(byte[0] & 127) << (7 * took);
            took += 1;
            if byte[0] < 128 {
                return Ok(Some((out, took)));
            }
        }
    }

    /// What the next field is, how long, and how many bytes said so. Every field of a model and its net that matters here has a
    /// length; a plain number is passed over.
    fn next(&mut self) -> Result<Option<(u64, u64, u64)>, Unspoken> {
        let Some((key, took)) = self.number()? else {
            return Ok(None);
        };
        let (long, more) = self.number()?.ok_or(SHORT)?;
        match key & 7 {
            0 => Ok(Some((0, 0, took + more))),
            2 => Ok(Some((key >> 3, long, took + more))),
            _ => Err("the net's file is damaged".into()),
        }
    }

    /// The field itself.
    fn take(&mut self, long: u64) -> Result<&[u8], Unspoken> {
        self.field.clear();
        let mut part = self.from.by_ref().take(long);
        let came = part
            .read_to_end(&mut self.field)
            .map_err(|why| unread(&why))?;
        if came as u64 == long {
            Ok(&self.field)
        } else {
            Err(SHORT.into())
        }
    }
}

fn unread(why: &std::io::Error) -> Unspoken {
    format!("the net's file: {why}").into()
}

/// Reads a net.
///
/// # Errors
/// When the file is damaged, or holds numbers of a kind not known here.
pub(crate) fn read(from: impl BufRead) -> Result<File, Unspoken> {
    let field = Vec::new();
    let mut model = Stream { from, field };
    let mut file = File::default();
    while let Some((what, long, _)) = model.next()? {
        if what != 7 {
            model.take(long)?;
            continue;
        }
        let mut left = long;
        while left > 0 {
            let (what, long, said) = model.next()?.ok_or(SHORT)?;
            left = left.checked_sub(long.saturating_add(said)).ok_or(SHORT)?;
            let is = model.take(long)?;
            match what {
                1 => file.steps.push(step(is)?),
                5 => {
                    let (name, is) = numbers(is)?;
                    file.taught.insert(name, is);
                }
                12 => file.out.push(named(is)?),
                _ => {}
            }
        }
    }
    Ok(file)
}
