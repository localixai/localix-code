//! A system on which each thread multiplies by itself.

use super::Multiplies;

/// The processor's own wide registers, a set for each core.
pub(crate) enum Threads {}

impl Multiplies for Threads {
    const IS_ONE: bool = false;
}
