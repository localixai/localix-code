//! The switch (`docs/link.md`, "Remote access"): off until turned on, kept in `remote.json`; the
//! link is given the account's token only while it is on; a change written by
//! `localixd remote on` with no `serve` is followed once the folder's watch says so.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "test code: a broken fixture is the test's failure"
)]

use std::time::Duration;

use localixd_account::secrets::Secret;
use localixd_contracts::ext::remote::LinkState;
use localixd_contracts::relay::RelayUrl;
use localixd_core::AccountAnswer;
use tokio::sync::{mpsc, watch};

use super::*;

fn home() -> tempfile::TempDir {
    tempfile::tempdir().unwrap()
}

#[test]
fn no_file_is_off_and_a_written_switch_reads_back() {
    let home = home();
    assert_eq!(read(home.path()), Ok(false));
    save(home.path(), true).unwrap();
    assert_eq!(read(home.path()), Ok(true));
    save(home.path(), false).unwrap();
    assert_eq!(read(home.path()), Ok(false));
    std::fs::write(home.path().join(REMOTE_FILE), "on").unwrap();
    assert!(read(home.path()).is_err());
}

async fn started(home: &Path) -> (Started, watch::Sender<Option<Secret>>) {
    let (token_told, token) = watch::channel(Some(Secret::new("t.e.st".to_owned())));
    let (renew, _refused) = mpsc::channel(4);
    let setup = RemoteSetup {
        home: home.to_owned(),
        log: Logger::from_env(None),
        // Nothing listens there: the relay is told nothing, and the switch turns all the same.
        relay: RelayUrl::try_from("http://127.0.0.1:9".to_owned()).unwrap(),
        token,
        renew: Renewer::new(renew),
    };
    (start(setup).await, token_told)
}

#[tokio::test]
async fn off_the_link_has_no_token_and_on_it_has_the_accounts() {
    let home = home();
    let (started, token) = started(home.path()).await;
    let mut gated = started.gated.clone();
    assert!(gated.borrow().is_none(), "off until it is turned on");
    assert!(!started.handle.now().borrow().on);
    assert_eq!(started.handle.set(true).await, AccountAnswer::Done);
    gated.wait_for(Option::is_some).await.unwrap();
    assert_eq!(read(home.path()), Ok(true), "kept");
    started.link.send_replace(LinkState::Connected);
    let mut now = started.handle.now();
    now.wait_for(|now| now.link == LinkState::Connected)
        .await
        .unwrap();
    // A signed-out account gives the link nothing, whatever the switch says.
    token.send_replace(None);
    gated.wait_for(Option::is_none).await.unwrap();
    token.send_replace(Some(Secret::new("t.e.st.2".to_owned())));
    gated.wait_for(Option::is_some).await.unwrap();
    assert_eq!(started.handle.set(false).await, AccountAnswer::Done);
    gated.wait_for(Option::is_none).await.unwrap();
    let now = *started.handle.now().borrow();
    assert_eq!((now.on, now.link), (false, LinkState::Offline));
}

#[tokio::test]
async fn a_switch_written_by_the_command_is_followed() {
    let home = home();
    let (started, _token) = started(home.path()).await;
    save(home.path(), true).unwrap();
    started.handle.file_changed();
    let mut gated = started.gated.clone();
    let on = tokio::time::timeout(Duration::from_secs(5), gated.wait_for(Option::is_some));
    on.await.unwrap().unwrap();
    assert!(started.handle.now().borrow().on);
}
