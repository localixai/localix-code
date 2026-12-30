//! What is computed number by number, and along the last side.
use crate::fault::Unspoken;
use std::cmp::Ordering;

use rayon::prelude::*;

use crate::kernels::product;
use crate::numbers::{count, exp};
use crate::tensor::{Data, Tensor, rows, spread, strides, together};

/// So many numbers at a time go to a thread.
const PART: usize = 16_384;

type Made = Result<Tensor, Unspoken>;

/// Every number by itself.
pub(crate) fn each(a: &Tensor, of: impl Fn(f32) -> f32 + Sync) -> Made {
    let a_all = a.reals()?;
    let mut out = vec![0.0; a_all.len()];
    out.par_chunks_mut(PART)
        .zip(a_all.par_chunks(PART))
        .for_each(|(out, a)| {
            for (to, &from) in out.iter_mut().zip(a) {
                *to = of(from);
            }
        });
    Ok(Tensor::real(a.dims.clone(), out))
}

fn pairs<A: Copy, B: Copy>(
    (a, b): (&[A], &[A]),
    (a_dims, b_dims): (&[usize], &[usize]),
    of: impl Fn(A, A) -> B,
) -> Result<(Vec<usize>, Vec<B>), Unspoken> {
    let dims = together(&[a_dims, b_dims])?;
    let far = [spread(a_dims, &dims), spread(b_dims, &dims)];
    let long = dims.last().copied().unwrap_or(1);
    let last = far.each_ref().map(|far| far.last().copied().unwrap_or(0));
    let mut out = Vec::with_capacity(dims.iter().product());
    rows(&dims, &far, |[at_a, at_b]| match last {
        [1, 1] => out.extend(
            (a[at_a..at_a + long].iter().zip(&b[at_b..at_b + long])).map(|(&a, &b)| of(a, b)),
        ),
        [1, _] => out.extend(a[at_a..at_a + long].iter().map(|&a| of(a, b[at_b]))),
        [_, 1] => out.extend(b[at_b..at_b + long].iter().map(|&b| of(a[at_a], b))),
        _ => out.extend((0..long).map(|_| of(a[at_a], b[at_b]))),
    });
    Ok((dims, out))
}

/// Two together, number by number; `real` and `whole` are the same for each kind.
pub(crate) fn both(
    a: &Tensor,
    b: &Tensor,
    real: impl Fn(f32, f32) -> f32,
    whole: impl Fn(i64, i64) -> i64,
) -> Made {
    match (&a.data, &b.data) {
        (Data::Real(x), Data::Real(y)) => {
            pairs((x, y), (&a.dims, &b.dims), real).map(|(dims, out)| Tensor::real(dims, out))
        }
        (Data::Whole(x), Data::Whole(y)) => {
            pairs((x, y), (&a.dims, &b.dims), whole).map(|(dims, out)| Tensor::whole(dims, out))
        }
        _ => Err("two kinds of numbers do not go together".into()),
    }
}

/// Where they are the same.
pub(crate) fn same(a: &Tensor, b: &Tensor) -> Made {
    let dims = (&a.dims[..], &b.dims[..]);
    let (dims, out) = match (&a.data, &b.data) {
        (Data::Real(x), Data::Real(y)) => pairs((x, y), dims, |a, b| {
            i64::from(a.partial_cmp(&b) == Some(Ordering::Equal))
        })?,
        (Data::Whole(x), Data::Whole(y)) => pairs((x, y), dims, |a, b| i64::from(a == b))?,
        _ => return Err("two kinds of numbers do not go together".into()),
    };
    Ok(Tensor::whole(dims, out))
}

/// `a` where `is`, else `b`.
pub(crate) fn either(is: &Tensor, a: &Tensor, b: &Tensor) -> Made {
    fn pick<T: Copy>(
        (is, is_dims): (&[i64], &[usize]),
        (yes, yes_dims): (&[T], &[usize]),
        (no, no_dims): (&[T], &[usize]),
    ) -> Result<(Vec<usize>, Vec<T>), Unspoken> {
        let dims = together(&[is_dims, yes_dims, no_dims])?;
        let far = [is_dims, yes_dims, no_dims].map(|of| spread(of, &dims));
        let long = dims.last().copied().unwrap_or(1);
        let [is_by, yes_by, no_by] = far.each_ref().map(|far| far.last().copied().unwrap_or(0));
        let mut out = Vec::with_capacity(dims.iter().product());
        rows(&dims, &far, |[at_is, at_yes, at_no]| {
            out.extend((0..long).map(|at| {
                if is[at_is + at * is_by] == 0 {
                    no[at_no + at * no_by]
                } else {
                    yes[at_yes + at * yes_by]
                }
            }));
        });
        Ok((dims, out))
    }
    let is = (is.wholes()?, &is.dims[..]);
    match (&a.data, &b.data) {
        (Data::Real(x), Data::Real(y)) => {
            pick(is, (x, &a.dims), (y, &b.dims)).map(|(dims, out)| Tensor::real(dims, out))
        }
        (Data::Whole(x), Data::Whole(y)) => {
            pick(is, (x, &a.dims), (y, &b.dims)).map(|(dims, out)| Tensor::whole(dims, out))
        }
        _ => Err("two kinds of numbers do not go together".into()),
    }
}

/// Each row along the last side becomes shares of one.
pub(crate) fn shares(a: &Tensor) -> Made {
    let long = a.dims.last().copied().unwrap_or(1).max(1);
    let mut out = a.reals()?.to_vec();
    out.par_chunks_mut(long).with_min_len(256).for_each(|row| {
        let most = row.iter().copied().fold(f32::NEG_INFINITY, f32::max);
        for one in row.iter_mut() {
            *one = exp(*one - most);
        }
        let sum: f32 = row.iter().sum();
        for one in row.iter_mut() {
            *one /= sum;
        }
    });
    Ok(Tensor::real(a.dims.clone(), out))
}

/// The sum of a row, eight numbers side by side, as the processor adds them fastest.
fn total(row: &[f32], of: impl Fn(f32) -> f32) -> f32 {
    let (eights, rest) = row.as_chunks::<8>();
    let mut sums = [0.0; 8];
    for eight in eights {
        for (sum, &one) in sums.iter_mut().zip(eight) {
            *sum += of(one);
        }
    }
    sums.iter().sum::<f32>() + rest.iter().map(|&one| of(one)).sum::<f32>()
}

/// Each row along the last side is brought to a middle of nought and a width of one, then to its own scale.
pub(crate) fn level(a: &Tensor, scale: &Tensor, shift: &Tensor, least: f32) -> Made {
    let (scale, shift) = (scale.reals()?, shift.reals()?);
    let mut out = a.reals()?.to_vec();
    let long = scale.len();
    out.par_chunks_mut(long).with_min_len(64).for_each(|row| {
        let count = count(long);
        let middle = total(row, |one| one) / count;
        let wide = total(row, |one| (one - middle) * (one - middle)) / count;
        let by = (wide + least).sqrt().recip();
        for ((one, scale), shift) in row.iter_mut().zip(scale).zip(shift) {
            *one = ((*one - middle) * by).mul_add(*scale, *shift);
        }
    });
    Ok(Tensor::real(a.dims.clone(), out))
}

/// Rows by columns, over whatever sides come before.
pub(crate) fn matrices(a: &Tensor, b: &Tensor) -> Made {
    let ([a_more @ .., high, deep], [b_more @ .., b_deep, wide]) = (&a.dims[..], &b.dims[..])
    else {
        return Err("rows by columns needs both".into());
    };
    if deep != b_deep {
        return Err(format!("{:?} by {:?}", a.dims, b.dims).into());
    }
    let (x, y) = (a.reals()?, b.reals()?);
    let more = together(&[a_more, b_more])?;
    let mut dims = more.clone();
    dims.extend([high, wide]);
    let mut out = vec![0.0; dims.iter().product()];
    if b_more.is_empty() {
        product(x, y, &mut out, (*deep, *wide));
        return Ok(Tensor::real(dims, out));
    }
    let count: usize = more.iter().product();
    let (far_a, far_b, far) = (spread(a_more, &more), spread(b_more, &more), strides(&more));
    for (at, out) in out.chunks_mut(high * wide).enumerate().take(count) {
        let begins = |by: &[usize]| -> usize {
            (far.iter().zip(&more).zip(by))
                .map(|((far, side), by)| at / far % side * by)
                .sum()
        };
        let (at_a, at_b) = (begins(&far_a) * high * deep, begins(&far_b) * deep * wide);
        product(
            &x[at_a..at_a + high * deep],
            &y[at_b..at_b + deep * wide],
            out,
            (*deep, *wide),
        );
    }
    Ok(Tensor::real(dims, out))
}
