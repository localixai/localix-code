//! The session service's store in memory (docs/SESSION.md, `kind = "memory"`): every call one step
//! under the store's lock, answered at once, and a lease per session, an async lock held for one
//! refresh, so a second request waits for the first's rotated token. Gone when the process exits.

mod store;

pub use store::MemoryStore;
