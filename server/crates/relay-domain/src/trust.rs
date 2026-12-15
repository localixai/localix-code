//! An account's trust log, `localix-trust/1`: the signed, hash-chained list of the account's
//! devices that the relay keeps and every device checks. The entry's bytes (`entry.rs`) and the
//! rule that takes one (`apply.rs`) are the contract; the relay admits to an account's machines
//! only a device the log holds (docs/RELAY.md, "Trust log").

mod apply;
mod bytes;
mod entry;
mod refusal;
mod state;
mod text;

pub use apply::Change;
pub use entry::{Body, DeviceEntry, ENTRY_MOST, EnrollKey, Entry, KeyId, TRUST_DOMAIN, Unsigned};
pub use refusal::LogRefusal;
pub use state::{DEVICES_MOST, DeviceRecord, KeyRecord, LOG_MOST, LogState, OPEN_KEYS_MOST};
pub use text::{LogField, LogText, PLATFORMS};

#[cfg(test)]
#[path = "trust_tests.rs"]
pub(crate) mod tests;
