//! Steps that compute nothing and only put numbers elsewhere.
use crate::fault::Unspoken;
use crate::tensor::{Data, Tensor, counted, rows, spread, strides};
use localixd_nets::kernels;
use localixd_nets::numbers::whole;

type Made = Result<Tensor, Unspoken>;

/// A place counted from the end where it is negative.
///
/// # Errors
/// When there is no such place.
pub(crate) fn place(at: i64, count: usize) -> Result<usize, Unspoken> {
    let from = usize::try_from(at).ok();
    from.or_else(|| {
        usize::try_from(at.unsigned_abs())
            .ok()
            .and_then(|back| count.checked_sub(back))
    })
    .filter(|at| *at < count)
    .ok_or_else(|| "a place there is not".into())
}

/// The same is done to either kind of numbers.
macro_rules! of_either {
    ($data:expr, $all:ident => $make:expr) => {
        match $data {
            Data::Real($all) => Data::Real(Vec::<f32>::into($make)),
            Data::Whole($all) => Data::Whole(Vec::<i64>::into($make)),
        }
    };
}

/// Numbers picked in the order of `out`, each side moving by `far` from `start`.
fn picked<T: Copy>(all: &[T], start: usize, out: &[usize], far: &[isize]) -> Vec<T> {
    let mut to = Vec::with_capacity(out.iter().product());
    if out.contains(&0) {
        return to;
    }
    let (long, step) = (
        out.last().copied().unwrap_or(1),
        far.last().copied().unwrap_or(0),
    );
    let outer = out.len().saturating_sub(1);
    let mut at = vec![0; outer];
    let mut from = start;
    loop {
        if step == 1 {
            to.extend_from_slice(&all[from..from + long]);
        } else {
            to.extend((0..long).map(|n| all[from.wrapping_add_signed(step * n.cast_signed())]));
        }
        let mut side = outer;
        loop {
            if side == 0 {
                return to;
            }
            side -= 1;
            at[side] += 1;
            from = from.wrapping_add_signed(far[side]);
            if at[side] < out[side] {
                break;
            }
            from = from.wrapping_add_signed(-far[side] * out[side].cast_signed());
            at[side] = 0;
        }
    }
}

/// Its sides in another order.
pub(crate) fn turned(a: &Tensor, order: &[i64]) -> Made {
    let far = strides(&a.dims);
    let order: Vec<usize> = if order.is_empty() {
        (0..a.dims.len()).rev().collect()
    } else {
        order
            .iter()
            .map(|&side| place(side, a.dims.len()))
            .collect::<Result<_, _>>()?
    };
    if order.len() != a.dims.len() || (0..order.len()).any(|side| !order.contains(&side)) {
        return Err("sides in no order of theirs".into());
    }
    let dims: Vec<usize> = order.iter().map(|&side| a.dims[side]).collect();
    if let (&[0, 2, 1], Data::Real(all)) = (&order[..], &a.data) {
        let mut out = Vec::with_capacity(all.len());
        for rows in all.chunks_exact((dims[1] * dims[2]).max(1)) {
            kernels::turned(rows, dims[1], None, &mut out);
        }
        return Ok(Tensor::real(dims, out));
    }
    let far: Vec<isize> = order.iter().map(|&side| far[side].cast_signed()).collect();
    let data = of_either!(&a.data, all => picked(all, 0, &dims, &far));
    Ok(Tensor { dims, data })
}

/// Repeated along sides of one until it is of that shape.
pub(crate) fn wide(a: &Tensor, dims: Vec<usize>) -> Tensor {
    let far: Vec<isize> = spread(&a.dims, &dims)
        .into_iter()
        .map(usize::cast_signed)
        .collect();
    let data = of_either!(&a.data, all => picked(all, 0, &dims, &far));
    Tensor { dims, data }
}

/// Each `part` of them so many times, one after another.
fn repeated<T: Copy>(all: &[T], part: usize, times: usize) -> Vec<T> {
    let mut out = Vec::with_capacity(all.len() * times);
    for part in all.chunks_exact(part.max(1)) {
        (0..times).for_each(|_| out.extend_from_slice(part));
    }
    out
}

/// The whole of it, several times over along each side.
pub(crate) fn tiled(a: &Tensor, times: &[i64]) -> Made {
    if times.len() != a.dims.len() {
        return Err("not as many times as there are sides".into());
    }
    let mut out = a.clone();
    for (side, &times) in times.iter().enumerate() {
        let count = usize::try_from(times).map_err(|_negative| "a negative number of times")?;
        if count != 1 {
            let part: usize = out.dims[side..].iter().product();
            let mut dims = out.dims.clone();
            dims[side] = dims[side].saturating_mul(count);
            counted(&dims)?;
            let data = of_either!(&out.data, all => repeated(all, part, count));
            out = Tensor { dims, data };
        }
    }
    Ok(out)
}

/// One after another along that side.
pub(crate) fn joined(all: &[&Tensor], side: usize) -> Made {
    fn join<T: Copy>(all: &[(&[T], usize)]) -> Vec<T> {
        let times = all
            .iter()
            .find(|(_, part)| *part > 0)
            .map_or(0, |(all, part)| all.len() / part);
        let mut out = Vec::with_capacity(all.iter().map(|(all, _)| all.len()).sum());
        for at in 0..times {
            for (all, part) in all {
                out.extend_from_slice(&all[at * part..(at + 1) * part]);
            }
        }
        out
    }
    let first = all.first().ok_or("nothing to join")?;
    let mut dims = first.dims.clone();
    let alike = |one: &&Tensor| {
        let sides = one.dims.iter().zip(&dims).enumerate();
        one.dims.len() == dims.len() && sides.into_iter().all(|(at, (a, b))| at == side || a == b)
    };
    if side >= dims.len() || !all.iter().all(alike) {
        return Err("no such side to join along".into());
    }
    let long = all.iter().map(|one| one.dims[side]);
    dims[side] = long.fold(0, usize::saturating_add);
    counted(&dims)?;
    let part = |one: &Tensor| one.dims[side..].iter().product();
    let data = if first.reals().is_ok() {
        let all: Vec<_> = all
            .iter()
            .map(|one| Ok((one.reals()?, part(one))))
            .collect::<Result<_, Unspoken>>()?;
        return Ok(Tensor::real(dims, join(&all)));
    } else {
        let all: Vec<_> = all
            .iter()
            .map(|one| Ok((one.wholes()?, part(one))))
            .collect::<Result<_, Unspoken>>()?;
        join(&all)
    };
    Ok(Tensor::whole(dims, data))
}

/// The ones at those places along a side.
pub(crate) fn taken(a: &Tensor, places: &Tensor, side: usize) -> Made {
    let (before, count) = (a.dims[..side].iter().product::<usize>(), a.dims[side]);
    let part: usize = a.dims[side + 1..].iter().product();
    let at: Vec<usize> = places
        .wholes()?
        .iter()
        .map(|&at| place(at, count))
        .collect::<Result<_, _>>()?;
    let mut dims = a.dims[..side].to_vec();
    dims.extend(&places.dims);
    dims.extend(&a.dims[side + 1..]);
    if counted(&dims)? == 0 {
        let data = of_either!(&a.data, none => none[..0].to_vec());
        return Ok(Tensor { dims, data });
    }
    let begins = (0..before).flat_map(|row| at.iter().map(move |at| (row * count + at) * part));
    let data = of_either!(&a.data, all => begins.flat_map(|from| all[from..from + part].iter().copied()).collect());
    Ok(Tensor { dims, data })
}

/// What lies between two places along each named side, every so many.
pub(crate) fn between(
    a: &Tensor,
    starts: &[i64],
    ends: &[i64],
    sides: &[i64],
    steps: &[i64],
) -> Made {
    let mut dims = a.dims.clone();
    let mut far: Vec<isize> = strides(&a.dims)
        .into_iter()
        .map(usize::cast_signed)
        .collect();
    let mut from = 0;
    for (at, (&start, &end)) in starts.iter().zip(ends).enumerate() {
        let side = match sides.get(at) {
            Some(&side) => place(side, a.dims.len())?,
            None => at,
        };
        let step = steps.get(at).copied().unwrap_or(1);
        let long = a.dims.get(side).ok_or("a side there is not")?;
        let long = long.cast_signed() as i64;
        if step == 0 {
            return Err("steps of nought along a side".into());
        }
        if long == 0 {
            continue;
        }
        // A longer step than all of the side comes to the first alone, too.
        let step = step.clamp(-long, long);
        let count = |place: i64| if place < 0 { place + long } else { place };
        let (start, end) = if step > 0 {
            (count(start).clamp(0, long), count(end).clamp(0, long))
        } else {
            (
                count(start).clamp(0, long - 1),
                if end < -long {
                    -1
                } else {
                    count(end).clamp(-1, long - 1)
                },
            )
        };
        let many = if step > 0 {
            (end - start + step - 1) / step
        } else {
            (start - end - step - 1) / -step
        };
        dims[side] = usize::try_from(many.max(0)).unwrap_or(0);
        from += usize::try_from(start).unwrap_or(0) * far[side].unsigned_abs();
        far[side] *= isize::try_from(step).map_err(|_wide| "a step too far")?;
    }
    let data = of_either!(&a.data, all => picked(all, from, &dims, &far));
    Ok(Tensor { dims, data })
}

/// More at both ends of each side: `with`, or, none, the last number there again.
pub(crate) fn padded(a: &Tensor, pads: &[i64], with: Option<f32>) -> Made {
    let rank = a.dims.len();
    let mut out = a.clone();
    for side in 0..rank {
        let count = |at: usize| {
            let more = pads.get(at).copied().unwrap_or(0);
            usize::try_from(more).map_err(|_negative| Unspoken::from("less than nothing at an end"))
        };
        let (before, after) = (count(side)?, count(side + rank)?);
        if before == 0 && after == 0 {
            continue;
        }
        if out.dims[side] == 0 && with.is_none() {
            return Err("nothing there to put more of".into());
        }
        let mut dims = out.dims.clone();
        dims[side] = dims[side].saturating_add(before).saturating_add(after);
        counted(&dims)?;
        let end = |at: i64, count: usize| -> Made {
            let mut dims = out.dims.clone();
            dims[side] = count;
            let Some(with) = with else {
                let side = i64::try_from(side).map_err(|_wide| "too many sides")?;
                let stop = if at < 0 { i64::MAX } else { 1 };
                return Ok(wide(&between(&out, &[at], &[stop], &[side], &[])?, dims));
            };
            let many = dims.iter().product();
            Ok(match out.data {
                Data::Real(_) => Tensor::real(dims, vec![with; many]),
                Data::Whole(_) => Tensor::whole(dims, vec![whole(with); many]),
            })
        };
        let (first, last) = (end(0, before)?, end(-1, after)?);
        out = joined(&[&first, &out, &last], side)?;
    }
    Ok(out)
}

/// The sums over those sides, which are gone after.
pub(crate) fn sums(a: &Tensor, sides: &[i64]) -> Made {
    let sides: Vec<usize> = sides
        .iter()
        .map(|&side| place(side, a.dims.len()))
        .collect::<Result<_, _>>()?;
    let kept: Vec<usize> = (a.dims.iter().enumerate())
        .map(|(at, &side)| if sides.contains(&at) { 1 } else { side })
        .collect();
    let mut out = vec![0.0; counted(&kept)?];
    let all = a.reals()?;
    let far = [strides(&a.dims), spread(&kept, &a.dims)];
    let long = a.dims.last().copied().unwrap_or(1);
    let step = far[1].last().copied().unwrap_or(0);
    rows(&a.dims, &far, |[from, to]| {
        for at in 0..long {
            out[to + at * step] += all[from + at];
        }
    });
    let dims = (a.dims.iter().enumerate())
        .filter(|(at, _)| !sides.contains(at))
        .map(|(_, &side)| side)
        .collect();
    Ok(Tensor::real(dims, out))
}
