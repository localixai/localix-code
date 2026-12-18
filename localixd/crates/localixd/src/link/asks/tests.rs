//! What the keeper answers a handshake's unknown key, by whose the relay said the stream is
//! (`docs/link.md`, "Whose a stream is"; S1): on a machine that admits by account only a stream
//! the relay marked a member's lets a new key in, as a device of the account; a guest's
//! (`/v1/reach`, `/v1/pair`), one with no word (an older relay, or a page's own stream) and every
//! stream of a machine that admits by the log are refused as an unknown key, as before admission
//! by account. A device once let in by account is let in again only so: on any other stream, or
//! once the machine admits by the log, its kept key is refused as an unknown one; revoked, it
//! stays out on a member's stream too. A device paired by an invite is what the files say.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

use localixd_account::secrets::Secret;
use localixd_contracts::access::DeviceGrant;
use localixd_contracts::relay::{Admission, RelayUrl};
use localixd_e2e::KeyPair;
use localixd_e2e::device::DeviceKey;
use localixd_link::frames::Client;
use tokio::sync::{mpsc, oneshot, watch};

use super::super::keeper::{Setup, start_on};
use super::super::wire::Wss;
use super::super::{Ask, KeeperMail, LinkHandle};
use crate::devices::KeyRefusal;
use crate::log::Logger;

/// A browser's key the machine has never seen.
const FRESH: [u8; 32] = [42; 32];

/// A keeper on `home`, signed out (so no link is dialled), admitting by `admits`; the token's
/// sender is held with it, so the keeper keeps following the account.
async fn keeper(home: &Path, admits: Admission) -> (LinkHandle, watch::Sender<Option<Secret>>) {
    let (account, token) = watch::channel(None);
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
        state: None,
    };
    let (link, _desk, running) = start_on(setup, Box::new(Wss)).await.unwrap();
    tokio::spawn(running);
    (link, account)
}

/// What the keeper answers a handshake of `key` on a stream the relay marked `client`.
async fn identify(
    link: &LinkHandle,
    key: [u8; 32],
    client: Client,
) -> Result<DeviceGrant, KeyRefusal> {
    let (reply, answer) = oneshot::channel();
    let ask = Ask::Identify { key, client, reply };
    link.mail.send(KeeperMail::Ask(ask)).await.unwrap();
    answer.await.unwrap()
}

fn devices(home: &Path) -> String {
    std::fs::read_to_string(home.join("devices.json")).unwrap_or_default()
}

/// "a guest-marked stream and an unmarked stream with an unknown key are refused in account
/// admission (the refusal a person of that key sees is the same as today's unknown key)"
#[tokio::test]
async fn by_account_a_guests_or_an_unmarked_stream_lets_no_new_key_in() {
    let home = tempfile::tempdir().unwrap();
    let (link, _account) = keeper(home.path(), Admission::Account).await;
    for client in [Client::Guest, Client::Unmarked] {
        let answered = identify(&link, FRESH, client).await;
        assert!(
            matches!(answered, Err(KeyRefusal::UnknownKey)),
            "{client:?}: {answered:?}"
        );
    }
    assert!(
        !devices(home.path()).contains("acct-"),
        "{}",
        devices(home.path())
    );
}

/// "a member-marked one is admitted"; being a member is the live condition of each stream: the
/// same key on a guest's or an unmarked stream is refused as an unknown key, on a member's again
/// let in as the same device, and once revoked here it stays out, member or not (S1).
#[tokio::test]
async fn by_account_a_kept_device_is_let_in_only_on_a_members_stream() {
    let home = tempfile::tempdir().unwrap();
    let (link, _account) = keeper(home.path(), Admission::Account).await;
    let grant = identify(&link, FRESH, Client::Member).await.unwrap();
    assert!(
        grant.device.as_str().starts_with("acct-"),
        "{}",
        grant.device
    );
    for client in [Client::Guest, Client::Unmarked] {
        let answered = identify(&link, FRESH, client).await;
        assert!(
            matches!(answered, Err(KeyRefusal::UnknownKey)),
            "{client:?}: {answered:?}"
        );
    }
    let again = identify(&link, FRESH, Client::Member).await.unwrap();
    assert_eq!(again.device, grant.device);
    crate::devices::revoke_device(home.path(), &grant.device).unwrap();
    let revoked = identify(&link, FRESH, Client::Member).await;
    assert!(matches!(revoked, Err(KeyRefusal::Revoked)), "{revoked:?}");
}

/// A machine back to `admission = "log"` lets no device of the account in by its kept entry, on
/// a member's stream either; back to the account, the same device is let in again.
#[tokio::test]
async fn a_device_let_in_by_account_is_refused_once_the_machine_admits_by_the_log() {
    let home = tempfile::tempdir().unwrap();
    let (by_account, _account) = keeper(home.path(), Admission::Account).await;
    let grant = identify(&by_account, FRESH, Client::Member).await.unwrap();
    by_account.stop().await;
    let (by_log, _signed) = keeper(home.path(), Admission::Log).await;
    let answered = identify(&by_log, FRESH, Client::Member).await;
    assert!(
        matches!(answered, Err(KeyRefusal::UnknownKey)),
        "{answered:?}"
    );
    by_log.stop().await;
    let (again, _signed) = keeper(home.path(), Admission::Account).await;
    let back = identify(&again, FRESH, Client::Member).await.unwrap();
    assert_eq!(back.device, grant.device);
}

/// A device paired by an invite (`web-*`) is what the files say on any stream: the rule is for
/// devices of the account alone.
#[tokio::test]
async fn a_paired_device_is_let_in_on_any_stream() {
    let home = tempfile::tempdir().unwrap();
    let paired = crate::devices::add_browser(home.path(), &FRESH, "phone", "owner").unwrap();
    let (link, _account) = keeper(home.path(), Admission::Account).await;
    for client in [Client::Guest, Client::Unmarked, Client::Member] {
        let grant = identify(&link, FRESH, client).await.unwrap();
        assert_eq!(grant.device, paired, "{client:?}");
    }
}

/// By the log, the relay's word lets nobody in: a device comes by approval or an invite.
#[tokio::test]
async fn by_the_log_not_even_a_members_stream_lets_a_new_key_in() {
    let home = tempfile::tempdir().unwrap();
    let (link, _account) = keeper(home.path(), Admission::Log).await;
    let answered = identify(&link, FRESH, Client::Member).await;
    assert!(
        matches!(answered, Err(KeyRefusal::UnknownKey)),
        "{answered:?}"
    );
    assert!(!devices(home.path()).contains("acct-"));
}

/// S7: what `access.unreadable` and `access.by_account_failed` log of a files' error is its kind
/// and cause, never the path of the person's home.
#[test]
fn a_files_error_is_logged_without_its_path() {
    let path = std::path::PathBuf::from("/Users/someone/.localixd/devices.json");
    let denied = || std::io::Error::from(std::io::ErrorKind::PermissionDenied);
    let devices = crate::devices::DevicesError::Read {
        path: path.clone(),
        source: denied(),
    };
    let boot = crate::boot::BootError::Read {
        path,
        source: denied(),
    };
    for logged in [
        super::said(devices.unpathed()),
        super::said(boot.unpathed()),
    ] {
        assert!(logged.starts_with("read: "), "{logged}");
        assert!(!logged.contains("someone"), "{logged}");
    }
}
