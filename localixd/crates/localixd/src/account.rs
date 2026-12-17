//! The shell's keeper of the person's Localix Account (`docs/account.md`): one task per daemon
//! owns the sign-in machine (`localixd-account`) and carries out what it asks, so every client,
//! and `localixd login` through the socket, sees one sign-in. The requests go to the issuer
//! through the `http` adapter (the system's trust store, a deadline past the issuer's 30 s hold
//! of a device code's ask), the browser's answer comes to a loopback port ([`callback`]), and
//! `account.json` is written private and whole. One timer is armed at the machine's next due
//! moment (E5). A secret is never logged (S7): what is logged is where the sign-in stands.
//!
//! The keeper is reached through an [`AccountKeeper`]: `serve` hands one to the adapters
//! ([`AccountLink`]); `localixd login` with no `serve` running starts its own in the command, and
//! a `serve` that starts meanwhile hears `account.json` change (its folder's watch) and takes the
//! sign-in up. The relay's refusal of its token ([`Renewer`]) renews it at once.

mod callback;
mod driver;
mod link;
mod page;
#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken run is the test's failure"
)]
mod sim;
mod wire;

use std::path::Path;

use localixd_account::secrets::Secret;
use localixd_account::{Account, Seed, Settings, Stored};
use localixd_contracts::ext::account::{AuthSnapshot, Issuer};
use localixd_contracts::relay::RelayUrl;
use localixd_core::{AccountAnswer, AccountAsk};
use tokio::sync::{mpsc, oneshot, watch};

pub use link::{AccountLink, RelayParts};

use crate::log::Logger;
use driver::{Ask, Clock, Told};

/// The file the sign-in is kept in, in the daemon's folder.
pub const ACCOUNT_FILE: &str = "account.json";

/// What a call is told when the keeper is gone (the daemon ending).
const GONE: &str = "the sign-in's keeper has stopped";

/// The calls waiting for the keeper at once: more wait for room (S6).
const ASKS: usize = 16;

/// How many words about a refused relay token wait for the keeper: one refusal asks one refresh,
/// so more than a few are the same word again and are dropped (S6).
const REFUSALS: usize = 4;

/// A handle on the running keeper: its calls, where the sign-in stands as it changes, the
/// relay's token as it is refreshed, the word that the relay refused it, and the word that
/// `account.json` changed on disk.
#[derive(Debug, Clone)]
pub struct AccountKeeper {
    asks: mpsc::Sender<Ask>,
    changes: watch::Receiver<AuthSnapshot>,
    relay: watch::Receiver<Option<Secret>>,
    renew: Renewer,
    reread: mpsc::Sender<()>,
}

/// Where the relay's refusal of its token is said: the link's 401 or 4401, a 401 of the relay's
/// list or log. The keeper renews the token at once (`docs/link.md`, "The token"), so nothing
/// sends the refused one again.
#[derive(Debug, Clone)]
pub struct Renewer(mpsc::Sender<Secret>);

impl Renewer {
    /// A renewer whose words go to `sender` (the keeper's own, or a test's).
    pub(crate) const fn new(sender: mpsc::Sender<Secret>) -> Self {
        Self(sender)
    }

    /// Says the relay refused `token`. A full queue already holds the same word: dropped.
    pub fn refused(&self, token: &str) {
        drop(self.0.try_send(Secret::new(token.to_owned())));
    }
}

impl AccountKeeper {
    /// Starts the keeper of the daemon folder `home`, signing in with `issuer` and, with a
    /// `relay`, keeping a token for it while signed in (`docs/account.md`, "The relay's token"):
    /// what `account.json` holds is read first (a file that does not read is shown as the
    /// problem, and the person signs in again).
    #[must_use]
    pub fn start(home: &Path, issuer: Issuer, relay: Option<&RelayUrl>, log: Logger) -> Self {
        let path = home.join(ACCOUNT_FILE);
        let loaded = read(&path);
        let clock = Clock::start();
        // A source that fails leaves the run's part of each `jti` zero: the moment and the count
        // still tell this run's proofs apart, and a refused one shows as the issuer's refusal.
        let mut run = [0_u8; 32];
        drop(localixd_e2e::random(&mut run));
        let settings = Settings {
            issuer,
            wall_ms: clock.wall_ms(),
            relay: relay.map(RelayUrl::address),
            run: Seed(run),
        };
        let account = Account::new(settings, loaded, clock.now());
        Self::run(account, wire::Net::new(path), clock, log)
    }

    /// Where the sign-in kept in `home` stands, read by the machine without a keeper: nothing is
    /// asked of the issuer (`localixd account` with no `serve` running).
    #[must_use]
    pub fn kept(home: &Path, issuer: Issuer) -> AuthSnapshot {
        let loaded = read(&home.join(ACCOUNT_FILE));
        // Read alone: no request is sent, so no proof is made.
        let settings = Settings {
            issuer,
            wall_ms: 0,
            relay: None,
            run: Seed([0; 32]),
        };
        Account::new(
            settings,
            loaded,
            localixd_contracts::time::Now::from_millis(0),
        )
        .snapshot()
    }

    /// The keeper on `wire`, from `account` (the simulation's own wire, V2).
    fn run(account: Account, wire: impl wire::Wire, clock: Clock, log: Logger) -> Self {
        let (asks, taken) = mpsc::channel(ASKS);
        let (renew, refused) = mpsc::channel(REFUSALS);
        let (reread, on_disk) = mpsc::channel(1);
        let (snapshot, changes) = watch::channel(account.snapshot());
        let (relay_told, relay) = watch::channel(None);
        let told = Told {
            snapshot,
            relay: relay_told,
        };
        let heard = driver::Heard {
            asks: taken,
            refused,
            changed: on_disk,
        };
        tokio::spawn(driver::run(account, wire, heard, told, (clock, log)));
        Self {
            asks,
            changes,
            relay,
            renew: Renewer::new(renew),
            reread,
        }
    }

    /// Where the relay's refusal of the token is said.
    #[must_use]
    pub fn renewer(&self) -> Renewer {
        self.renew.clone()
    }

    /// Says `account.json` changed on disk: the keeper reads it again, and takes up a sign-in
    /// another process kept while nobody is signed in here (`localixd login` that found no
    /// `serve`). One word waiting is enough: a full queue drops the next.
    pub fn kept_changed(&self) {
        let _full = self.reread.try_send(());
    }

    /// Asks the keeper `call` and waits for its answer.
    pub async fn ask(&self, call: AccountAsk) -> AccountAnswer {
        let (reply, answer) = oneshot::channel();
        if self.asks.send(Ask { call, reply }).await.is_err() {
            return AccountAnswer::Failed(GONE.to_owned());
        }
        answer
            .await
            .unwrap_or_else(|_gone| AccountAnswer::Failed(GONE.to_owned()))
    }

    /// Where the sign-in stands, told again at every change.
    #[must_use]
    pub fn changes(&self) -> watch::Receiver<AuthSnapshot> {
        self.changes.clone()
    }

    /// The relay's token, told again at every refresh, and `None` once signed out: the link
    /// follows it with no restart.
    #[must_use]
    pub fn relay_token(&self) -> watch::Receiver<Option<Secret>> {
        self.relay.clone()
    }
}

/// Whether `home` holds a sign-in (`account.json` reads as one), however it stands now.
pub(crate) fn holds_sign_in(home: &Path) -> bool {
    matches!(read(&home.join(ACCOUNT_FILE)), Ok(Some(_)))
}

/// What `account.json` holds: nothing when there is no file, or why it could not be read.
fn read(path: &Path) -> Result<Option<Stored>, String> {
    match std::fs::read(path) {
        Ok(bytes) => Stored::from_bytes(&bytes)
            .map(Some)
            .map_err(|why| format!("{}: {why}", path.display())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("{}: {error}", path.display())),
    }
}
