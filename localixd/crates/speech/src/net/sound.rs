//! The steps over a sound's channels.

use super::{Made, Now};
use crate::tensor::Tensor;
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
    let mut out = a.reals()?.to_vec();
    for (at, row) in out.chunks_mut(long).enumerate() {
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
    let ([times, channels, long], [goes, _, few]) = (&a.dims[..], &weights.dims[..]) else {
        return Err(format!("{:?} with {:?}", a.dims, weights.dims).into());
    };
    let apart = usize::try_from(now.wholes("dilations").first().copied().unwrap_or(1)).unwrap_or(1);
    if now.wholes("pads").iter().any(|&pad| pad != 0)
        || now.wholes("strides").iter().any(|&step| step != 1)
        || (few - 1) * apart >= *long
    {
        return Err("sums along a sound of a kind that is not known".into());
    }
    let (sound, few_) = (a.reals()?, weights.reals()?);
    let groups = usize::try_from(now.whole("group", 1)).unwrap_or(0);
    if groups != 1 && (groups != *channels || goes != channels) {
        return Err("channels in groups are not known".into());
    }
    let left = long - (few - 1) * apart;
    let mut out = Vec::with_capacity(times * goes * left);
    for sound in sound.chunks_exact(channels * long) {
        out.extend(if groups == 1 {
            kernels::all(sound, few_, *long, *few, apart)
        } else {
            kernels::alone(sound, few_, *long, apart)
        });
    }
    if let Some(shift) = now.maybe(2) {
        for (row, shift) in out.chunks_mut(left).zip(shift.reals()?.iter().cycle()) {
            for one in row {
                *one += shift;
            }
        }
    }
    Ok(Tensor::real(vec![*times, *goes, left], out))
}
