//! With the feature `client`, writes the protocol (`protocol.rs`); without it there is none to write.
#![allow(clippy::print_stdout, reason = "a build script speaks to cargo so")]

#[cfg(feature = "client")]
mod protocol;

#[cfg(feature = "client")]
fn main() -> Result<(), protocol::Failed> {
    protocol::write()
}

#[cfg(not(feature = "client"))]
fn main() {
    println!("cargo:rerun-if-changed=build");
}
