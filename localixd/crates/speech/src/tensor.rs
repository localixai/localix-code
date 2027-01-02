//! Numbers with a shape. Shared, not copied: most steps of a net only look at them another way.
use crate::fault::Unspoken;
use std::ops::{Deref, Range};
use std::sync::Arc;

use memmap2::Mmap;

/// The numbers. A truth value is a whole number, 0 or 1.
#[derive(Debug, Clone)]
pub enum Data {
    /// Real ones.
    Real(Reals),
    /// Whole ones: places, lengths, truths.
    Whole(Arc<Vec<i64>>),
}

/// Real numbers: their own, or a part of many more that lie together.
#[derive(Debug, Clone)]
pub enum Reals {
    /// Their own.
    Own(Arc<Vec<f32>>),
    /// Some of a net's weights, from the first of these bytes to the last.
    Part(Arc<Mmap>, Range<usize>),
}

impl Data {
    /// How many there are.
    #[must_use]
    pub fn len(&self) -> usize {
        match self {
            Self::Real(all) => all.len(),
            Self::Whole(all) => all.len(),
        }
    }

    /// Whether there are none.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

impl From<Vec<f32>> for Reals {
    fn from(all: Vec<f32>) -> Self {
        Self::Own(Arc::new(all))
    }
}

impl Deref for Reals {
    type Target = [f32];

    fn deref(&self) -> &[f32] {
        match self {
            Self::Own(all) => all,
            Self::Part(all, part) => {
                let bytes = all.get(part.clone()).unwrap_or_default();
                bytemuck::try_cast_slice(bytes).unwrap_or_default()
            }
        }
    }
}

/// Numbers in rows, the last side running fastest.
#[derive(Debug, Clone)]
pub struct Tensor {
    /// How long each side is; none, it is one number.
    pub dims: Vec<usize>,
    /// The numbers.
    pub data: Data,
}

impl Tensor {
    /// Real numbers of that shape.
    #[must_use]
    pub fn real(dims: Vec<usize>, data: Vec<f32>) -> Self {
        Self {
            dims,
            data: Data::Real(data.into()),
        }
    }

    /// Whole numbers of that shape.
    #[must_use]
    pub fn whole(dims: Vec<usize>, data: Vec<i64>) -> Self {
        Self {
            dims,
            data: Data::Whole(Arc::new(data)),
        }
    }

    /// How many numbers there are.
    #[must_use]
    pub fn count(&self) -> usize {
        self.dims.iter().product()
    }

    /// The same numbers in another shape.
    #[must_use]
    pub fn shaped(&self, dims: Vec<usize>) -> Self {
        Self {
            dims,
            data: self.data.clone(),
        }
    }

    /// Its real numbers.
    ///
    /// # Errors
    /// When it holds whole ones.
    pub fn reals(&self) -> Result<&[f32], Unspoken> {
        match &self.data {
            Data::Real(data) => Ok(data),
            Data::Whole(_) => Err("whole numbers where real ones belong".into()),
        }
    }

    /// Its whole numbers.
    ///
    /// # Errors
    /// When it holds real ones.
    pub fn wholes(&self) -> Result<&[i64], Unspoken> {
        match &self.data {
            Data::Whole(data) => Ok(data),
            Data::Real(_) => Err("real numbers where whole ones belong".into()),
        }
    }
}

/// More numbers than any step of a net gives: the longest sentence takes a tenth of it.
const MOST: usize = 1 << 26;
/// And more sides than they have.
const SIDES: usize = 16;

/// How many numbers a shape has.
///
/// # Errors
/// When there are more than any net has: what asks for that is no net, and its memory is not asked for (S6).
pub(crate) fn counted(dims: &[usize]) -> Result<usize, Unspoken> {
    // Where one side has nothing the others are bounded too: what is worked out of a few of them is a number for each.
    let whole = |all: usize, side: &usize| all.checked_mul((*side).max(1));
    let count = dims.iter().try_fold(1, whole);
    if dims.len() > SIDES || count.is_none_or(|count| count > MOST) {
        return Err("too many numbers".into());
    }
    Ok(dims.iter().product())
}

/// How far apart neighbours of each side lie.
pub(crate) fn strides(dims: &[usize]) -> Vec<usize> {
    let mut far = 1_usize;
    let mut out: Vec<usize> = dims
        .iter()
        .rev()
        .map(|side| {
            let now = far;
            far = far.wrapping_mul(*side);
            now
        })
        .collect();
    out.reverse();
    out
}

/// The shape several come to together: a side of one stands for any length.
///
/// # Errors
/// When two sides differ.
pub(crate) fn together(all: &[&[usize]]) -> Result<Vec<usize>, Unspoken> {
    let rank = all.iter().map(|dims| dims.len()).max().unwrap_or(0);
    let mut out = vec![1; rank];
    for dims in all {
        for (to, &side) in out[rank - dims.len()..].iter_mut().zip(*dims) {
            if *to == 1 {
                *to = side;
            } else if side != 1 && side != *to {
                return Err("shapes that do not go together".into());
            }
        }
    }
    counted(&out)?;
    Ok(out)
}

/// The strides of `dims` as it stands for the wider `out`: a side of one does not move.
pub(crate) fn spread(dims: &[usize], out: &[usize]) -> Vec<usize> {
    let mut far = vec![0; out.len() - dims.len()];
    far.extend(
        strides(dims)
            .into_iter()
            .zip(dims)
            .map(|(stride, &side)| if side == 1 { 0 } else { stride }),
    );
    far
}

/// Calls `row` with where each of `N` begins, for every row (the last side) of `out`, in order.
pub(crate) fn rows<const N: usize>(
    out: &[usize],
    far: &[Vec<usize>; N],
    mut row: impl FnMut([usize; N]),
) {
    let outer = out.len().saturating_sub(1);
    if out.contains(&0) {
        return;
    }
    let mut at = vec![0; outer];
    let mut starts = [0; N];
    loop {
        row(starts);
        let mut side = outer;
        loop {
            if side == 0 {
                return;
            }
            side -= 1;
            at[side] += 1;
            for (start, far) in starts.iter_mut().zip(far) {
                *start += far[side];
            }
            if at[side] < out[side] {
                break;
            }
            for (start, far) in starts.iter_mut().zip(far) {
                *start -= far[side] * out[side];
            }
            at[side] = 0;
        }
    }
}
