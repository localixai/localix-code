//! What each step does, by the name the format gives it.

use super::fuse::{self, BLOCK};
use super::sound::{conv, known};
use super::{Made, Now};
use crate::fault::Unspoken;
use crate::onnx::Told;
use crate::tensor::{Data, Tensor, counted};
use crate::{math, shapes};
use localixd_nets::numbers::{self, real as as_real, whole};

pub(super) fn split(now: &Now) -> Result<Vec<Tensor>, Unspoken> {
    let (a, side) = (now.input(0)?, now.side(0)?);
    let count = now.step.gives.len();
    let sizes = match now.list(1)? {
        [] if count == 0 => return Err("parted into nothing".into()),
        [] => vec![i64::try_from(a.dims[side].div_ceil(count)).unwrap_or(0); count],
        sizes => sizes.to_vec(),
    };
    let mut from = 0_i64;
    let along = [i64::try_from(side).unwrap_or(0)];
    sizes
        .into_iter()
        .map(|size| {
            // Not negative, or it would be counted from the end.
            let to = from.saturating_add(size.max(0));
            let part = shapes::between(a, &[from], &[to], &along, &[]);
            from = to;
            part
        })
        .collect()
}

pub(super) fn make(now: &Now) -> Made {
    let first = now.input(0);
    let real = |of: fn(f32) -> f32| math::each(first.clone()?, of);
    match now.step.does.as_str() {
        "Add" => math::both(first?, now.input(1)?, |a, b| a + b, |a, b| a + b),
        "Sub" => math::both(first?, now.input(1)?, |a, b| a - b, |a, b| a - b),
        "Mul" => math::both(first?, now.input(1)?, |a, b| a * b, |a, b| a * b),
        "Div" => math::both(
            first?,
            now.input(1)?,
            |a, b| a / b,
            |a, b| a.checked_div(b).unwrap_or(0),
        ),
        "Pow" => power(first?, now.input(1)?),
        "Equal" => math::same(first?, now.input(1)?),
        "Where" => math::either(first?, now.input(1)?, now.input(2)?),
        "Erf" => real(numbers::erf),
        "Exp" => real(numbers::exp),
        "Relu" => real(|x| x.max(0.0)),
        "Tanh" => real(f32::tanh),
        "Sin" => real(f32::sin),
        "Cos" => real(f32::cos),
        "Softplus" => real(|x| x.max(0.0) + (-x.abs()).exp().ln_1p()),
        "Reciprocal" => real(f32::recip),
        "Clip" => clipped(now),
        "PRelu" => {
            let slope = now.input(1)?.reals()?.first().copied().unwrap_or(0.0);
            math::each(first?, |x| if x < 0.0 { x * slope } else { x })
        }
        "Softmax" => math::shares(along_last(now)?),
        "LayerNormalization" => math::level(
            along_last(now)?,
            now.input(1)?,
            now.input(2)?,
            now.real("epsilon", 1e-5),
        ),
        "BatchNormalization" => known(now),
        "MatMul" => math::matrices(first?, now.input(1)?),
        "Gemm" => {
            let one = |name| (now.real(name, 1.0) - 1.0).abs() < f32::EPSILON;
            if now.whole("transA", 0) != 0 || !one("alpha") || !one("beta") {
                return Err("rows by columns of a kind that is not known".into());
            }
            let weights = now.input(1)?;
            let weights = match now.whole("transB", 0) {
                0 => weights.clone(),
                _ => shapes::turned(weights, &[])?,
            };
            math::both(
                &math::matrices(first?, &weights)?,
                now.input(2)?,
                |a, b| a + b,
                |a, b| a + b,
            )
        }
        "Conv" => conv(now),
        BLOCK => fuse::run(now),
        _ => shape(now),
    }
}

/// What is computed along its last side, where that is the one that is meant (`forms.rs`).
fn along_last<'a>(now: &Now<'a>) -> Result<&'a Tensor, Unspoken> {
    let a = now.input(0)?;
    if now.side(-1)? + 1 == a.dims.len() {
        Ok(a)
    } else {
        Err("along another side than the last".into())
    }
}

fn shape(now: &Now) -> Made {
    let a = now.input(0)?;
    match now.step.does.as_str() {
        "Cast" => Ok(cast(a, now.whole("to", 1))),
        "Concat" => {
            let all: Vec<&Tensor> = now.takes.iter().copied().flatten().collect();
            shapes::joined(&all, now.side(0)?)
        }
        "ConstantOfShape" => {
            let dims = sides(a.wholes()?)?;
            counted(&dims)?;
            match now.step.told.get("value") {
                Some(Told::Numbers(one)) if one.count() == 1 => {
                    Ok(shapes::wide(&one.shaped(vec![1; dims.len()]), dims))
                }
                _ => Ok(shapes::wide(
                    &Tensor::real(vec![1; dims.len()], vec![0.0]),
                    dims,
                )),
            }
        }
        "Expand" => {
            let to = sides(now.list(1)?)?;
            Ok(shapes::wide(a, crate::tensor::together(&[&a.dims, &to])?))
        }
        "Gather" => shapes::taken(a, now.input(1)?, now.side(0)?),
        "Pad" => {
            let edge =
                matches!(now.step.told.get("mode"), Some(Told::Word(mode)) if mode == "edge");
            let with = now
                .maybe(2)
                .map_or(Ok(0.0), |one| first_of(&cast(one, 1), 0.0))?;
            shapes::padded(a, now.list(1)?, (!edge).then_some(with))
        }
        "ReduceSum" => shapes::sums(a, now.list(1)?),
        "Reshape" => reshaped(a, now.list(1)?),
        "Shape" => {
            let all: Vec<i64> = a
                .dims
                .iter()
                .map(|&side| i64::try_from(side).unwrap_or(0))
                .collect();
            Ok(Tensor::whole(vec![all.len()], all))
        }
        "Slice" => shapes::between(a, now.list(1)?, now.list(2)?, now.list(3)?, now.list(4)?),
        "Squeeze" => {
            let gone: Vec<usize> = (now.list(1)?.iter())
                .map(|&side| shapes::place(side, a.dims.len()))
                .collect::<Result<_, _>>()?;
            let kept = |(at, side): &(usize, &usize)| {
                if gone.is_empty() {
                    **side != 1
                } else {
                    !gone.contains(at)
                }
            };
            Ok(a.shaped(
                (a.dims.iter().enumerate())
                    .filter(kept)
                    .map(|(_, &side)| side)
                    .collect(),
            ))
        }
        "Tile" => shapes::tiled(a, now.list(1)?),
        "Transpose" => shapes::turned(a, now.wholes("perm")),
        "Unsqueeze" => {
            let more = now.list(1)?;
            let mut at: Vec<usize> = (more.iter())
                .map(|&side| shapes::place(side, a.dims.len() + more.len()))
                .collect::<Result<_, _>>()?;
            at.sort_unstable();
            let mut dims = a.dims.clone();
            for side in at {
                dims.insert(side, 1);
            }
            Ok(a.shaped(dims))
        }
        _ => Err("a step that is not known".into()),
    }
}

/// The number a step was given, or `else_` where it was given one of none: an input left out may be written so.
fn first_of(one: &Tensor, else_: f32) -> Result<f32, Unspoken> {
    Ok(one.reals()?.first().copied().unwrap_or(else_))
}

fn sides(all: &[i64]) -> Result<Vec<usize>, Unspoken> {
    all.iter()
        .map(|&side| usize::try_from(side).map_err(|_negative| "a negative side".into()))
        .collect()
}

pub(super) fn reshaped(a: &Tensor, to: &[i64]) -> Made {
    let mut dims: Vec<usize> = (to.iter().enumerate())
        .map(|(at, &side)| match side {
            0 => a.dims.get(at).copied().unwrap_or(0),
            -1 => 1,
            side => usize::try_from(side).unwrap_or(0),
        })
        .collect();
    if let Some(at) = to.iter().position(|&side| side == -1) {
        dims[at] = a.count() / counted(&dims)?.max(1);
    }
    if counted(&dims)? != a.count() {
        return Err("another shape for not as many numbers".into());
    }
    Ok(a.shaped(dims))
}

/// The kinds of the format: 1 is real, 6 and 7 whole, 9 true or not.
fn cast(a: &Tensor, to: i64) -> Tensor {
    let data = match (&a.data, to) {
        (Data::Whole(all), 1) => {
            Data::Real(all.iter().map(|&x| as_real(x)).collect::<Vec<_>>().into())
        }
        (Data::Whole(all), 9) => Data::Whole(
            all.iter()
                .map(|&x| i64::from(x != 0))
                .collect::<Vec<_>>()
                .into(),
        ),
        (Data::Real(all), 9) => Data::Whole(
            all.iter()
                .map(|&x| i64::from(x != 0.0))
                .collect::<Vec<_>>()
                .into(),
        ),
        (Data::Real(all), 6 | 7) => {
            Data::Whole(all.iter().map(|&x| whole(x)).collect::<Vec<_>>().into())
        }
        (same, _) => same.clone(),
    };
    Tensor {
        dims: a.dims.clone(),
        data,
    }
}

fn power(a: &Tensor, by: &Tensor) -> Made {
    let raise = |a: f32, b: f32| {
        if b.total_cmp(&2.0).is_eq() {
            a * a
        } else {
            a.powf(b)
        }
    };
    let out = math::both(&cast(a, 1), &cast(by, 1), raise, |a, _| a)?;
    Ok(if a.wholes().is_ok() {
        cast(&out, 7)
    } else {
        out
    })
}

fn clipped(now: &Now) -> Made {
    let end = |at: usize| now.maybe(at).map(|one| cast(one, 1));
    let one = |end: Option<Tensor>, else_: f32| end.map_or(Ok(else_), |end| first_of(&end, else_));
    let (least, most) = (one(end(1), f32::MIN)?, one(end(2), f32::MAX)?);
    let a = now.input(0)?;
    let out = math::each(&cast(a, 1), |x| x.max(least).min(most))?;
    Ok(if a.wholes().is_ok() {
        cast(&out, 7)
    } else {
        out
    })
}
