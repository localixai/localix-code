//! The lock npm writes for a package, whose packages' names and addresses are anyone's (V5): nothing
//! panics, and what reads holds its property. The property is `localixd-registry`'s, shared with its stable tests
//! (`crates/registry/tests/support/fuzzing.rs`, run over this target's corpus by `props`).

#![no_main]

use libfuzzer_sys::fuzz_target;

#[path = "../../crates/registry/tests/support/fuzzing.rs"]
#[allow(dead_code, reason = "each target runs one of the shared properties")]
mod fuzzing;

fuzz_target!(|data: &[u8]| fuzzing::registry_npm_lock(data));
