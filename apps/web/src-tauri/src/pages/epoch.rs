//! A page's epoch (TERM-136): the name of one load of its document, new at every navigation the
//! page commits (a reload too), so what the person picked or the agent read on one document is
//! told apart from the next (`PageState.epoch`, `PickedElement.epoch`). A number counted across
//! the app's pages after a token drawn once a run, so no epoch of an earlier run comes again after
//! a restart, when a page's id does.

use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU64, Ordering};

/// This run's token: the system's random seed of a hasher, drawn once.
fn run() -> u64 {
    static RUN: OnceLock<u64> = OnceLock::new();
    *RUN.get_or_init(|| RandomState::new().build_hasher().finish())
}

/// The loads counted so far, across the app's pages.
static LOADS: AtomicU64 = AtomicU64::new(0);

/// A new epoch.
pub(crate) fn next() -> String {
    let load = LOADS.fetch_add(1, Ordering::Relaxed).saturating_add(1);
    format!("{:016x}-{load}", run())
}

#[cfg(test)]
mod tests {
    use super::next;

    #[test]
    fn every_load_has_an_epoch_of_its_own_in_this_run() {
        let (first, second) = (next(), next());
        assert_ne!(first, second);
        let token = |epoch: &str| epoch.split('-').next().map(str::to_owned);
        assert_eq!(token(&first), token(&second), "one run, one token");
        assert_eq!(token(&first).map(|token| token.len()), Some(16));
    }
}
