//! What the nets do most, as one step. Nearly all of their work is a block that widens every place of a sound fourfold, bends
//! it (the Gaussian unit) and narrows it again; the file says it as eight steps, two of which only turn the numbers over. Said
//! as one, [`BLOCK`], it takes the places as they lay before that, all variants of the sound together.

use std::collections::{HashMap, HashSet};

use super::{Made, Now};
use crate::onnx::{Step, Told};
use crate::tensor::{Tensor, counted};
use localixd_nets::kernels;

/// The name of the step, which is none of the format's.
pub(super) const BLOCK: &str = "Block";

/// The eight steps in the order each takes the one before.
const EIGHT: [&str; 8] = [
    "Transpose",
    "Conv",
    "Div",
    "Erf",
    "Add",
    "Mul",
    "Mul",
    "Conv",
];

/// The steps with every such block as one.
pub(super) fn fused(steps: Vec<Step>, taught: &HashMap<String, Tensor>) -> Vec<Step> {
    let mut taken: HashMap<&str, Vec<usize>> = HashMap::new();
    for (at, step) in steps.iter().enumerate() {
        for name in &step.takes {
            taken.entry(name).or_default().push(at);
        }
    }
    let mut gone = HashSet::new();
    let mut whole = HashMap::new();
    for at in 0..steps.len() {
        if let Some((block, eight)) = block(&steps, taught, &taken, at) {
            gone.extend(eight);
            whole.insert(eight[7], block);
        }
    }
    let kept = steps.into_iter().enumerate();
    kept.filter_map(|(at, step)| {
        whole
            .remove(&at)
            .or_else(|| (!gone.contains(&at)).then_some(step))
    })
    .collect()
}

/// The block that begins with the step `at`, and its eight steps; none, it is another.
fn block(
    steps: &[Step],
    taught: &HashMap<String, Tensor>,
    taken: &HashMap<&str, Vec<usize>>,
    at: usize,
) -> Option<(Step, [usize; 8])> {
    let mut eight = [at; 8];
    let after = |at: usize| taken.get(steps.get(at)?.gives.first()?.as_str());
    for place in 1..8 {
        let next = after(eight[place - 1])?;
        // The widened places are taken twice: to be bent, and to be multiplied by that.
        let is = |at: &&usize| steps[**at].does == EIGHT[place];
        eight[place] = *next.iter().find(is)?;
        if next.len() != if place == 2 { 2 } else { 1 } {
            return None;
        }
    }
    let of = |place: usize| &steps[eight[place]];
    let number = |place: usize| {
        let one = of(place).takes.iter().find_map(|name| taught.get(name))?;
        (one.count() == 1).then(|| one.reals().ok()?.first().copied())?
    };
    let near = |place, wanted: f32| number(place).is_some_and(|is| (is - wanted).abs() < 1e-6);
    let each = |place: usize| {
        let [_, weights, shift] = &of(place).takes[..] else {
            return None;
        };
        let plain = taught.get(weights)?.dims.last() == Some(&1)
            && !matches!(of(place).told.get("group"), Some(Told::Whole(many)) if *many != 1);
        plain.then(|| [weights.clone(), shift.clone()])
    };
    let turned = matches!(of(0).told.get("perm"), Some(Told::Wholes(to)) if to == &[0, 2, 1]);
    let bends = near(2, std::f32::consts::SQRT_2) && near(4, 1.0) && near(6, 0.5);
    let own = of(5).takes.contains(of(1).gives.first()?);
    if of(0).does != EIGHT[0] || !turned || !bends || !own {
        return None;
    }
    let mut inputs = vec![of(0).takes.first()?.clone()];
    inputs.extend(each(1)?);
    inputs.extend(each(7)?);
    let block = Step {
        does: BLOCK.to_owned(),
        takes: inputs,
        gives: of(7).gives.clone(),
        told: HashMap::new(),
    };
    Some((block, eight))
}

/// The block computed: places by channels in, channels by places out.
pub(super) fn run(now: &Now) -> Made {
    let input = now.input(0)?;
    let [times, long, channels] = input.dims[..] else {
        return Err("a block takes a sound".into());
    };
    let of = |at: usize| now.input(at)?.reals();
    let (widen, narrow) = ((of(1)?, of(2)?), (of(3)?, of(4)?));
    let goes = narrow.1.len();
    let middle = widen.1.len();
    if widen.0.len() != channels * middle || narrow.0.len() != middle * goes {
        return Err("a block of weights that do not go together".into());
    }
    let mut wide = vec![0.0; counted(&[times, long, middle])?];
    kernels::placed(
        input.reals()?,
        widen.0,
        (&mut wide, 0.0),
        (channels, widen.1.len()),
    );
    kernels::bent(&mut wide, widen.1);
    let mut out = vec![0.0; counted(&[times, long, goes])?];
    kernels::placed(&wide, narrow.0, (&mut out, 0.0), (widen.1.len(), goes));
    let mut turned = Vec::with_capacity(out.len());
    for places in out.chunks_exact((long * goes).max(1)) {
        kernels::turned(places, goes, Some(narrow.1), &mut turned);
    }
    Ok(Tensor::real(vec![times, goes, long], turned))
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use super::*;

    #[test]
    fn the_block_of_the_file_is_one_step_and_nothing_else_is() {
        let file =
            crate::onnx::read(&include_bytes!("../../tests/fixtures/steps.onnx")[..]).unwrap();
        let mut taught = file.taught;
        let mut steps = file.steps;
        steps.retain(|step| {
            let Some(Told::Numbers(is)) = step.told.get("value") else {
                return true;
            };
            if step.does == "Constant" {
                taught.insert(step.gives[0].clone(), is.clone());
            }
            step.does != "Constant"
        });
        let before = steps.len();
        let after = fused(steps, &taught);
        assert_eq!(after.len(), before - 7);
        assert_eq!(after.iter().filter(|step| step.does == BLOCK).count(), 1);
    }
}
