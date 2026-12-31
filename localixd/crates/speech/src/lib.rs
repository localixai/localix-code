//! A text spoken on this machine: a [`Speaker`] turns a sentence into sound with the four nets of Supertonic 3, read from
//! their authors' own files (`onnx`) and computed here, step by step (`net`, over `math`, `shapes` and `kernels`). It has no
//! network and no program of others: that model is a few dozen plain steps, and a runtime for any model would be tens of
//! megabytes for each system. How near it is to such a runtime is held by `tests/spoken.rs`.
//!
//! [`Speeches`] is the port a text is said by ([`Saying`](localixd_contracts::saying::Saying)).
//! A text comes a sentence at a time ([`sentences`]), so the first is heard while the next is worked out.

mod fault;
mod kernels;
mod math;
mod net;
mod numbers;
mod onnx;
mod os;
mod shapes;
mod speaker;
mod speeches;
mod tensor;
mod text;

pub use fault::Unspoken;
pub use net::Net;
pub use onnx::{Bits, pack};
pub use speaker::{FILES, Manner, RATE, Speaker};
pub use speeches::Speeches;
pub use tensor::{Data, Tensor};
pub use text::sentences;
