//! What a case looks at on the relay: the dials and how each went, the links admitted and open,
//! every frame of a client's stream, the nameplates the machines said, the accounts' logs as the
//! relay truly holds them; and the waits for any of these.

use super::front::truth;
use super::{Dial, Relay, Seen};
use crate::Failure;
use relay_application::TrustLog;
use relay_crypto::{Ed25519Sha256, SystemClock};
use relay_domain::{DeviceId, Sub};
use std::future::Future;
use std::sync::Arc;
use std::time::Duration;
use tokio::time::error::Elapsed;
use tokio::time::timeout;

/// `work` within `within`, its timer made on the runtime that runs it.
async fn within_runtime<T>(within: Duration, work: impl Future<Output = T>) -> Result<T, Elapsed> {
    timeout(within, work).await
}

/// What a wait waits for.
#[derive(Debug)]
enum Until {
    /// This many links admitted, ever.
    Dialled(usize),
    /// Exactly this many links open now.
    Open(usize),
    /// A machine holds this nameplate (`true`), or no longer does.
    Pairing(String, bool),
}

impl Relay {
    /// Every upgrade asked for, in order.
    #[must_use]
    pub fn dials(&self) -> Vec<Dial> {
        self.handle
            .block_on(async { self.front.state().await.dials.clone() })
    }

    /// Every frame of every client stream both ways, as the relay saw them.
    #[must_use]
    pub fn seen(&self) -> Vec<Seen> {
        self.handle
            .block_on(async { self.front.state().await.seen.clone() })
    }

    /// The links admitted so far.
    #[must_use]
    pub fn links_dialled(&self) -> usize {
        self.handle
            .block_on(async { self.front.state().await.links })
    }

    /// The links open now.
    #[must_use]
    pub fn links_open(&self) -> usize {
        self.handle
            .block_on(async { self.front.state().await.links_open() })
    }

    /// The nameplates the machines say they hold invites under, oldest first, less those
    /// withdrawn (`docs/link.md`, "Pairing from anywhere").
    #[must_use]
    pub fn pairings(&self) -> Vec<String> {
        self.handle.block_on(async {
            let state = self.front.state().await;
            state
                .pairings
                .iter()
                .map(|(nameplate, _)| nameplate.clone())
                .collect()
        })
    }

    /// How many entries `account`'s log truly holds.
    #[must_use]
    pub fn log_seq(&self, account: &str) -> usize {
        self.handle.block_on(truth(&self.front, account)).len()
    }

    /// Waits until `n` links have been admitted, ever.
    ///
    /// # Errors
    /// A [`Failure`] naming the dials so far when `within` passed first.
    pub fn wait_link(&self, n: usize, within: Duration) -> Result<(), Failure> {
        self.wait(&Until::Dialled(n), within)
    }

    /// Waits until exactly `n` links are open.
    ///
    /// # Errors
    /// As [`Relay::wait_link`].
    pub fn wait_open(&self, n: usize, within: Duration) -> Result<(), Failure> {
        self.wait(&Until::Open(n), within)
    }

    /// Waits until a machine says it holds an invite under `nameplate` (`held`), or until it
    /// withdrew it (`!held`).
    ///
    /// # Errors
    /// As [`Relay::wait_link`].
    pub fn wait_pairing(
        &self,
        nameplate: &str,
        held: bool,
        within: Duration,
    ) -> Result<(), Failure> {
        self.wait(&Until::Pairing(nameplate.to_owned(), held), within)
    }

    fn wait(&self, until: &Until, within: Duration) -> Result<(), Failure> {
        let met = self.handle.block_on(within_runtime(
            within,
            self.front.until(|state| {
                let holds = match until {
                    Until::Dialled(n) => state.links >= *n,
                    Until::Open(n) => state.links_open() == *n,
                    Until::Pairing(nameplate, held) => {
                        state.pairings.iter().any(|(said, _)| said == nameplate) == *held
                    }
                };
                holds.then_some(())
            }),
        ));
        met.map_err(|elapsed| {
            Failure(format!(
                "{until:?} not met in {within:?} ({elapsed}); dials: {:?}",
                self.dials()
            ))
        })
    }

    /// Waits until the device of the `n`-th link dialled (from 1) is in its account's log, as the
    /// relay reads the log.
    ///
    /// # Errors
    /// As [`Relay::wait_link`].
    pub fn wait_trusted(&self, n: usize, within: Duration) -> Result<(), Failure> {
        let met = self.handle.block_on(within_runtime(within, async {
            loop {
                let changed = self.front.changed.notified();
                tokio::pin!(changed);
                changed.as_mut().enable();
                let dials = self.front.state().await.dials.clone();
                let link = dials
                    .iter()
                    .filter(|dial| dial.path == "/v1/link")
                    .nth(n - 1);
                let who = link.and_then(|dial| Some((dial.account.clone()?, dial.device.clone()?)));
                if let Some((account, device)) = who
                    && let Some(device) = DeviceId::parse(&device)
                {
                    // A fresh log each look: no cache of its own between two.
                    let fresh = TrustLog::new(
                        Arc::clone(&self.front.store) as _,
                        Arc::new(Ed25519Sha256),
                        Arc::new(SystemClock),
                    );
                    if fresh
                        .state(&Sub::new(account))
                        .await
                        .is_ok_and(|s| s.trusts(&device))
                    {
                        return;
                    }
                }
                // A taken entry makes the relay tell every link of the account its tip: that frame
                // through the front wakes this.
                changed.await;
            }
        }));
        met.map_err(|elapsed| {
            Failure(format!(
                "link {n} not trusted in {within:?} ({elapsed}); dials: {:?}",
                self.dials()
            ))
        })
    }
}
