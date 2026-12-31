//! The steps over a sound's channels.

use super::{Made, Now};
use crate::tensor::{Tensor, counted};
use localixd_nets::kernels;
use localixd_nets::numbers::more;

/// Each channel brought to the middle and width it was taught to have.
pub(super) fn known(now: &Now) -> Made {
    let a = now.input(0)?;
    let [_, channels, long] = a.dims[..] else {
        return Err("a sound has channels".into());
    };
    let of = |at: usize| now.input(at)?.reals();
    let (scale, shift, middle, wide) = (of(1)?, of(2)?, of(3)?, of(4)?);
    let least = now.real("epsilon", 1e-5);
    if [scale, shift, middle, wide]
        .iter()
        .any(|all| all.len() != channels)
    {
        return Err(format!("{channels} channels taught other than so many").into());
    }
    let mut out = a.reals()?.to_vec();
    for (at, row) in out.chunks_mut(long.max(1)).enumerate() {
        let (at, by) = (
            at % channels,
            scale[at % channels] / (wide[at % channels] + least).sqrt(),
        );
        for one in row {
            *one = more(*one - middle[at], by, shift[at]);
        }
    }
    Ok(Tensor::real(a.dims.clone(), out))
}

pub(super) fn conv(now: &Now) -> Made {
    let (a, weights) = (now.input(0)?, now.input(1)?);
    let ([times, channels, long], [goes, each, few]) = (&a.dims[..], &weights.dims[..]) else {
        return Err(format!("{:?} with {:?}", a.dims, weights.dims).into());
    };
    let apart = usize::try_from(now.wholes("dilations").first().copied().unwrap_or(1)).unwrap_or(1);
    if now.wholes("pads").iter().any(|&pad| pad != 0)
        || now.wholes("strides").iter().any(|&step| step != 1)
        || *few == 0
        || *channels == 0
        || (few - 1)
            .checked_mul(apart)
            .is_none_or(|over| over >= *long)
    {
        return Err("sums along a sound of a kind that is not known".into());
    }
    let (sound, few_) = (a.reals()?, weights.reals()?);
    let groups = usize::try_from(now.whole("group", 1)).unwrap_or(0);
    if groups != 1 && (groups != *channels || goes != channels) {
        return Err("channels in groups are not known".into());
    }
    if each.checked_mul(groups) != Some(*channels) {
        return Err(format!("{:?} with {:?}", a.dims, weights.dims).into());
    }
    let left = long - (few - 1) * apart;
    let mut out = Vec::with_capacity(counted(&[*times, *goes, left])?);
    for sound in sound.chunks_exact(channels * long) {
        out.extend(if groups == 1 {
            kernels::all(sound, few_, *long, *few, apart)
        } else {
            kernels::alone(sound, few_, *long, apart)
        });
    }
    if let Some(shift) = now.maybe(2) {
        let shift = shift.reals()?;
        if shift.len() != *goes {
            return Err(format!("{goes} channels moved by {}", shift.len()).into());
        }
        for (row, shift) in out.chunks_mut(left).zip(shift.iter().cycle()) {
            for one in row {
                *one += shift;
            }
        }
    }
    Ok(Tensor::real(vec![*times, *goes, left], out))
}
