//! What the nets of a voice are computed with, whether it is spoken (`localixd-speech`) or heard
//! (`localixd-voice`): rows by columns ([`kernels`]), the curves between them ([`numbers`]), and weights that stay in
//! the few bits their file has them in ([`packed`]); the files come by [`files`] and their bytes are read by [`wire`]. It knows no net.
//!
//! On a Mac a product goes to the processor's matrix unit, through the system's own library; elsewhere the threads share
//! it (`os`). Nothing here is `unsafe`: the wide registers are the compiler's to use.

mod dots;
pub mod files;
pub mod guard;
pub mod kernels;
pub mod numbers;
mod os;
pub mod packed;
pub mod wire;
