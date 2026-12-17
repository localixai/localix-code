//! The relay's trust logs in memory (docs/RELAY.md, "Configuration": `[store] kind = "memory"`):
//! each account's entries, enrollments and computers behind one mutex, so an append is one atomic
//! step. Nothing survives the
//! process; the tests and a relay tried on one computer keep their logs here.

mod enroll;
mod trust;

pub use trust::MemoryTrust;
