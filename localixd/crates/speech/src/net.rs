//! Computes a net: its steps one after another, each number kept only as long as a later step needs it.
use std::collections::HashMap;

use crate::fault::Unspoken;
use crate::onnx::{self, Step, Told};
use crate::shapes;
use crate::tensor::Tensor;

mod forms;
mod fuse;
mod packed;
mod sound;
mod steps;
#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken expectation is the test's failure"
)]
mod tests;

use steps::{make, split};

type Made = Result<Tensor, Unspoken>;

/// More numbers than the steps of a net hold at once (S6): a minute of speech takes a sixth of it.
const HELD: usize = 1 << 27;

/// A net that is ready to compute.
#[derive(Debug)]
pub struct Net {
    steps: Vec<Step>,
    taught: HashMap<String, Tensor>,
    out: String,
    /// The names no step after that one needs.
    done: Vec<Vec<String>>,
}

/// The inputs and the settings of one step.
struct Now<'a> {
    step: &'a Step,
    takes: Vec<Option<&'a Tensor>>,
}

impl<'a> Now<'a> {
    fn maybe(&self, at: usize) -> Option<&'a Tensor> {
        self.takes.get(at).copied().flatten()
    }

    fn input(&self, at: usize) -> Result<&'a Tensor, Unspoken> {
        self.maybe(at)
            .ok_or_else(|| Unspoken::read(format!("its input {at} is missing")))
    }

    fn whole(&self, name: &str, else_: i64) -> i64 {
        match self.step.told.get(name) {
            Some(Told::Whole(is)) => *is,
            _ => else_,
        }
    }

    fn real(&self, name: &str, else_: f32) -> f32 {
        match self.step.told.get(name) {
            Some(Told::Real(is)) => *is,
            _ => else_,
        }
    }

    fn wholes(&self, name: &str) -> &'a [i64] {
        match self.step.told.get(name) {
            Some(Told::Wholes(all)) => all,
            _ => &[],
        }
    }

    fn side(&self, else_: i64) -> Result<usize, Unspoken> {
        shapes::place(self.whole("axis", else_), self.input(0)?.dims.len())
    }

    /// Whole numbers another step computed.
    fn list(&self, at: usize) -> Result<&'a [i64], Unspoken> {
        self.maybe(at).map_or(Ok(&[]), Tensor::wholes)
    }
}

impl Net {
    /// Reads a net from its file.
    ///
    /// # Errors
    /// When the file is damaged.
    pub fn read(from: impl std::io::BufRead) -> Result<Self, Unspoken> {
        let onnx::File {
            mut steps,
            mut taught,
            packed: few,
            out,
        } = onnx::read(from)?;
        // What is only said in the file is known before anything is computed.
        steps.retain_mut(|step| {
            let is = if step.does == "Constant" {
                step.told.remove("value")
            } else {
                None
            };
            let Some((Told::Numbers(is), name)) = is.zip(step.gives.first()) else {
                return true;
            };
            taught.insert(name.clone(), is);
            false
        });
        let out = out.into_iter().next().ok_or("the net gives nothing")?;
        let steps = packed::unpacked(steps, &mut taught, few)?;
        forms::known(&steps, &taught)?;
        let steps = fuse::fused(steps, &taught);
        let mut done = vec![Vec::new(); steps.len()];
        let mut seen = std::collections::HashSet::from([out.clone()]);
        for (step, done) in steps.iter().zip(&mut done).rev() {
            for name in step.takes.iter().chain(&step.gives) {
                if seen.insert(name.clone()) {
                    done.push(name.clone());
                }
            }
        }
        Ok(Self {
            steps,
            taught,
            out,
            done,
        })
    }

    /// What it makes of those inputs.
    ///
    /// # Errors
    /// When an input is missing or of a wrong shape, or a step is not known here.
    pub fn run(&self, given: impl IntoIterator<Item = (&'static str, Tensor)>) -> Made {
        self.within(HELD, given)
    }

    /// The same, where what its steps hold at once is `most` numbers.
    fn within(&self, most: usize, given: impl IntoIterator<Item = (&'static str, Tensor)>) -> Made {
        let mut made: HashMap<&str, Tensor> = given.into_iter().collect();
        let mut held: usize = made.values().map(|one| one.data.len()).sum();
        for (step, done) in self.steps.iter().zip(&self.done) {
            let takes = step
                .takes
                .iter()
                .map(|name| made.get(name.as_str()).or_else(|| self.taught.get(name)))
                .collect();
            let now = Now { step, takes };
            let why = |why: Unspoken| why.of(&format!("{} {:?}", step.does, step.gives));
            let new = if step.does == "Split" {
                split(&now).map_err(why)?
            } else {
                vec![make(&now).map_err(why)?]
            };
            let long = |one: Option<Tensor>| one.map_or(0, |one| one.data.len());
            for (name, one) in step.gives.iter().zip(new) {
                held += one.data.len();
                held -= long(made.insert(name, one));
            }
            if held > most {
                return Err(why("more numbers at once than a net has".into()));
            }
            for name in done {
                held -= long(made.remove(name.as_str()));
            }
        }
        made.remove(self.out.as_str())
            .ok_or_else(|| "the net gave nothing".into())
    }
}
