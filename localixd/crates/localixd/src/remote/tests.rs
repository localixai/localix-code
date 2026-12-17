//! The switch (`docs/link.md`, "Remote access"): off until turned on, kept in `remote.json`; the
//! link is given the account's token only while it is on; a change written by
//! `localixd remote on` with no `serve` is followed once the folder's watch says so. A machine
//! signed in with it off says so to the relay once as it starts and once when a sign-in is taken
//! up, so a row a machine before 0.11 left `remote: true` reads off (a relay of the test's own
//! records what it is told).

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
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::TcpListener;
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

/// A relay that records each request as `METHOD path body` and answers `status`.
async fn relay_answering(status: &'static str) -> (RelayUrl, mpsc::Receiver<String>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let (recorder, told) = mpsc::channel(16);
    tokio::spawn(async move {
        while let Ok((mut socket, _)) = listener.accept().await {
            let mut read = Vec::new();
            let mut chunk = [0_u8; 4096];
            let (head, body) = loop {
                let got = socket.read(&mut chunk).await.unwrap_or(0);
                if got == 0 {
                    break (String::from_utf8_lossy(&read).to_string(), String::new());
                }
                read.extend_from_slice(&chunk[..got]);
                let text = String::from_utf8_lossy(&read).to_string();
                if let Some((head, body)) = text.split_once("\r\n\r\n") {
                    let length = head
                        .lines()
                        .find_map(|line| {
                            line.to_ascii_lowercase()
                                .strip_prefix("content-length:")
                                .map(|n| n.trim().parse::<usize>().unwrap())
                        })
                        .unwrap_or(0);
                    if body.len() >= length {
                        break (head.to_owned(), body.to_owned());
                    }
                }
            };
            let line = head.lines().next().unwrap_or_default();
            let mut words = line.split(' ');
            let said = format!("{} {} {body}", words.next().unwrap(), words.next().unwrap());
            recorder.send(said).await.unwrap();
            let answer =
                format!("HTTP/1.1 {status}\r\ncontent-length: 0\r\nconnection: close\r\n\r\n");
            socket.write_all(answer.as_bytes()).await.unwrap();
        }
    });
    (RelayUrl::try_from(url).unwrap(), told)
}

async fn started_at(
    home: &Path,
    relay: RelayUrl,
    signed_in: bool,
) -> (Started, watch::Sender<Option<Secret>>) {
    let first = signed_in.then(|| Secret::new("t.e.st".to_owned()));
    let (token_told, token) = watch::channel(first);
    let (renew, _refused) = mpsc::channel(4);
    let setup = RemoteSetup {
        home: home.to_owned(),
        log: Logger::from_env(None),
        relay,
        token,
        renew: Renewer::new(renew),
    };
    (start(setup).await, token_told)
}

const OFF: &str = r#"PUT /v1/machines/self {"remote":false}"#;

/// What the relay was told next, within five seconds.
async fn next(told: &mut mpsc::Receiver<String>) -> Option<String> {
    tokio::time::timeout(Duration::from_secs(5), told.recv())
        .await
        .ok()
        .flatten()
}

/// "a machine that is signed in and whose remote access is off tells the relay so once when it
/// starts"; a renewed token is the same sign-in, and says nothing again.
#[tokio::test]
async fn signed_in_with_remote_access_off_the_relay_is_told_once_at_the_start() {
    let home = home();
    let (relay, mut told) = relay_answering("204 No Content").await;
    let (started, token) = started_at(home.path(), relay, true).await;
    assert_eq!(next(&mut told).await.as_deref().unwrap_or_default(), OFF);
    token.send_replace(Some(Secret::new("t.e.st.renewed".to_owned())));
    // Room for a tell, were one coming: the keeper takes the token at once.
    assert_eq!(
        tokio::time::timeout(Duration::from_millis(300), told.recv())
            .await
            .ok(),
        None,
        "said again for a renewed token"
    );
    assert!(
        started.gated.borrow().is_none(),
        "no link is dialled for it"
    );
}

/// Signed out at the start, nothing is told until a sign-in is taken up, then once; on,
/// nothing is told (the link's hello says it); a 404 (no row) is harmless.
#[tokio::test]
async fn signed_out_or_on_the_relay_is_told_nothing_at_the_start() {
    let home = home();
    let (relay, mut told) = relay_answering("404 Not Found").await;
    let (started, token) = started_at(home.path(), relay.clone(), false).await;
    assert_eq!(started.handle.set(false).await, AccountAnswer::Done);
    assert!(told.try_recv().is_err(), "told while signed out");
    token.send_replace(Some(Secret::new("t.e.st".to_owned())));
    assert_eq!(next(&mut told).await.as_deref().unwrap_or_default(), OFF);
    let on = tempfile::tempdir().unwrap();
    save(on.path(), true).unwrap();
    let (started, _token) = started_at(on.path(), relay, true).await;
    assert_eq!(started.handle.set(true).await, AccountAnswer::Done);
    assert!(told.try_recv().is_err(), "told with remote access on");
}

/// A sign-in kept in `account.json`, as a machine signed in under an earlier version holds one.
const SIGNED_IN: &str = r#"{
  "version": 2,
  "issuer": "https://id.localix.ai",
  "subject": "person-1",
  "email": "person@example.com",
  "refreshToken": "refresh-2",
  "dpopKey": "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc"
}
"#;

/// A home as an earlier `serve` left it: signed in or not, and its link's record when it held one.
fn left(signed_in: bool, linked: bool) -> tempfile::TempDir {
    let home = home();
    if signed_in {
        std::fs::write(home.path().join(crate::account::ACCOUNT_FILE), SIGNED_IN).unwrap();
    }
    if linked {
        std::fs::write(home.path().join("link.status.json"), "{}\n").unwrap();
    }
    home
}

/// "Upgrading: a computer that was reachable stays reachable": its first start with no
/// `remote.json`, signed in and linked before, is on and says so in the file; the second start
/// keeps the file's word.
#[tokio::test]
async fn a_machine_reachable_before_this_version_starts_with_remote_access_on() {
    let home = left(true, true);
    let (started, _token) = started(home.path()).await;
    assert!(started.handle.now().borrow().on);
    assert_eq!(read(home.path()), Ok(true), "written");
    save(home.path(), false).unwrap();
    let (again, _token) = started_at(
        home.path(),
        RelayUrl::try_from("http://127.0.0.1:9".to_owned()).unwrap(),
        true,
    )
    .await;
    assert!(
        !again.handle.now().borrow().on,
        "the file's word, once there is one"
    );
}

/// A machine not signed in at its first start (a fresh install signs in after it) writes off, and
/// a sign-in after leaves it off; one signed in by `localixd login` before any `serve` ran never
/// held a link, so it is a fresh install too.
#[tokio::test]
async fn a_fresh_machine_starts_with_remote_access_off_and_a_sign_in_leaves_it_off() {
    for (signed_in, linked) in [(false, false), (false, true), (true, false)] {
        let home = left(signed_in, linked);
        let (first, _token) = started(home.path()).await;
        assert!(!first.handle.now().borrow().on, "{signed_in} {linked}");
        assert_eq!(read(home.path()), Ok(false), "written");
        std::fs::write(home.path().join(crate::account::ACCOUNT_FILE), SIGNED_IN).unwrap();
        let (again, _token) = started(home.path()).await;
        assert!(
            !again.handle.now().borrow().on,
            "{signed_in} {linked}: still off"
        );
    }
}
