//! What the keeper publishes of the link for the account's state (`crate::remote`): up is
//! `connected`; up behind a relay that never says whose a stream is, on a machine that admits by
//! account, is `accountUnsupported` (`docs/link.md`, "Whose a stream is"), as nobody is let in by
//! account there; by the log the word changes nothing, and a stream of a link gone says nothing.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use localixd_account::secrets::Secret;
use localixd_contracts::ext::remote::LinkState;
use localixd_contracts::relay::{Admission, RelayUrl};
use localixd_e2e::KeyPair;
use localixd_e2e::device::DeviceKey;
use localixd_link::Control;
use tokio::sync::{mpsc, oneshot, watch};
use tokio::task::AbortHandle;

use super::super::keeper::{Setup, start_on};
use super::super::stream::Order;
use super::super::wire::{Wire, Written};
use super::super::{Ask, KeeperMail, LinkHandle, control, stream};
use crate::log::Logger;

/// A relay whose link opens at once and stays up; its streams never open.
struct Steady;

impl Wire for Steady {
    fn control(&mut self, dialing: control::Dialing) -> AbortHandle {
        tokio::spawn(async move {
            let opened = KeeperMail::Control {
                generation: dialing.generation,
                dial: dialing.dial,
                event: Control::Opened,
            };
            drop(dialing.keeper.send(opened).await);
            // Held open: what the keeper says goes nowhere.
            let _outgoing = dialing.outgoing;
            std::future::pending::<()>().await;
        })
        .abort_handle()
    }

    fn stream(&mut self, _dialing: stream::Dialing) -> mpsc::Sender<Order> {
        let (orders, heard) = mpsc::channel(4);
        tokio::spawn(async move {
            let _heard = heard;
            std::future::pending::<()>().await;
        });
        orders
    }

    fn status(&mut self, _path: PathBuf, _text: String) -> Written {
        Box::pin(async { Ok(()) })
    }
}

/// A keeper signed in, admitting by `admits`, its link up; what it publishes, and the token's
/// sender held so the sign-in stays.
async fn up(
    home: &Path,
    admits: Admission,
) -> (
    LinkHandle,
    watch::Receiver<LinkState>,
    watch::Sender<Option<Secret>>,
) {
    let (account, token) = watch::channel(Some(Secret::new("the-credential".to_owned())));
    let (state, published) = watch::channel(LinkState::Offline);
    let (mailbox, _shell) = mpsc::channel(1);
    let setup = Setup {
        home: home.to_path_buf(),
        env: BTreeMap::new(),
        log: Logger::from_env(None),
        mailbox,
        seed: 1,
        relay: RelayUrl::try_from("https://relay.test".to_owned()).unwrap(),
        token,
        identity: Arc::new(KeyPair::from_secret(&[7; 32])),
        device: Arc::new(DeviceKey::from_seed(&[9; 32])),
        trust: None,
        admits,
        renew: None,
        state: Some(state),
    };
    let (link, _desk, running) = start_on(setup, Box::new(Steady)).await.unwrap();
    tokio::spawn(running);
    let mut published = published;
    published
        .wait_for(|now| *now == LinkState::Connected)
        .await
        .unwrap();
    (link, published, account)
}

/// Tells the keeper a stream of link `generation` came with no word, then waits until the keeper
/// has taken it: an ask is answered after every mail before it.
async fn unmarked(link: &LinkHandle, generation: u64) {
    let mail = KeeperMail::Unmarked { generation };
    link.mail.send(mail).await.unwrap();
    let (reply, answer) = oneshot::channel();
    let nameplate = "0".repeat(32);
    let ask = KeeperMail::Ask(Ask::Invite { nameplate, reply });
    link.mail.send(ask).await.unwrap();
    answer.await.unwrap();
}

#[tokio::test]
async fn by_account_a_relay_that_never_marks_a_stream_is_said() {
    let home = tempfile::tempdir().unwrap();
    let (link, published, _account) = up(home.path(), Admission::Account).await;
    // A link gone (an older generation) says nothing of this one.
    unmarked(&link, 99).await;
    assert_eq!(*published.borrow(), LinkState::Connected);
    unmarked(&link, 1).await;
    assert_eq!(*published.borrow(), LinkState::AccountUnsupported);
}

#[tokio::test]
async fn by_the_log_the_word_changes_nothing() {
    let home = tempfile::tempdir().unwrap();
    let (link, published, _account) = up(home.path(), Admission::Log).await;
    unmarked(&link, 1).await;
    assert_eq!(*published.borrow(), LinkState::Connected);
}
