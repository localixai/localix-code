//! The matrix unit of a Mac's processor, reached through the system's own Accelerate: linking it is all that `ndarray`'s
//! product needs to work on it.

use blas_src as _;

use super::Multiplies;

/// One, for the whole machine.
pub(crate) enum MatrixUnit {}

impl Multiplies for MatrixUnit {
    const IS_ONE: bool = true;
}
