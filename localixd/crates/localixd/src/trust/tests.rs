//! The keeper's rules that no pair of machines shows well: which roles a change of the log ends,
//! and how many requests a machine answers in the time one may take.

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;

use localixd_account::secrets::Secret;
use localixd_contracts::ext::account::AuthSnapshot;
use localixd_contracts::relay::{Admission, RelayUrl};
use localixd_core::{AccountAnswer, TrustAsk};
use localixd_e2e::KeyPair;
use localixd_e2e::device::DeviceKey;
use localixd_trust::enroll::WHOLE;
use localixd_trust::frames::{self, Frame, Reason, Request};
use localixd_trust::{Body, DeviceRecord, KeyId, Limit, Log, LogId, Text};
use tokio::sync::{mpsc, watch};

use super::grown::roles_ended;
use super::store::{self, Kept};
use super::{TrustHandle, TrustSetup};
use crate::link::{KeeperMail, LinkHandle};
use crate::log::Logger;

mod removed;

const LOG: LogId = LogId::from_bytes([10; 16]);

fn record(key: &DeviceKey) -> DeviceRecord {
    let name = Text::new("box", Limit::Name).unwrap();
    let platform = Text::new("linux", Limit::Platform).unwrap();
    DeviceRecord::signed(key, &LOG, key.public(), name, platform)
}

/// `log` with `body` after it, signed by `key`.
fn grown(log: &Log, key: &DeviceKey, body: Body) -> Log {
    let mut next = log.clone();
    let entry = log.next(KeyId::of(&key.public()), body).unwrap();
    next.append(entry.sign(key)).unwrap();
    next
}

/// "each one removed since, and each one in the log by another entry now; not one the log never
/// held here, nor any as a log is dropped"
#[test]
fn a_role_ends_with_its_devices_entry() {
    let (own, other) = (
        DeviceKey::from_seed(&[1; 32]),
        DeviceKey::from_seed(&[2; 32]),
    );
    let id = KeyId::of(&other.public());
    let mut first = Log::default();
    let genesis = Log::genesis(LOG, record(&own)).sign(&own);
    first.append(genesis).unwrap();
    let joined = grown(&first, &own, Body::AddDevice(record(&other)));
    let named = Text::new("desk", Limit::Name).unwrap();
    let renamed = grown(&joined, &own, Body::Rename(id, named));
    let removed = grown(&renamed, &own, Body::Remove(id));
    let back = grown(&removed, &own, Body::AddDevice(record(&other)));
    let ends = |last: Option<&Log>, now: Option<&Log>| {
        let ended = roles_ended(last.and_then(Log::state), now.and_then(Log::state));
        assert!(ended.iter().all(|each| each.as_str() == id.to_string()));
        ended.len() == 1
    };
    assert!(!ends(Some(&first), Some(&joined)), "a line written ahead");
    assert!(!ends(Some(&joined), Some(&renamed)), "a rename");
    assert!(ends(Some(&renamed), Some(&removed)), "a removal");
    assert!(ends(Some(&renamed), Some(&back)), "both read at once");
    assert!(ends(Some(&removed), Some(&back)), "let in again");
    assert!(!ends(Some(&back), Some(&back)), "nothing new");
    assert!(ends(None, Some(&removed)), "removed, as first read");
    assert!(!ends(Some(&back), None), "the log dropped");
}

/// A keeper signed out for as long as it is held: its handle, and what it says on the link.
struct Running {
    trust: TrustHandle,
    link: mpsc::Receiver<KeeperMail>,
    _signed_out: (watch::Sender<Option<Secret>>, watch::Sender<AuthSnapshot>),
}

/// A keeper on `home`, whose log holds this machine alone.
fn keeper(home: &Path) -> Running {
    let own = DeviceKey::from_seed(&[1; 32]);
    let mut log = Log::default();
    log.append(Log::genesis(LOG, record(&own)).sign(&own))
        .unwrap();
    let kept = Kept {
        account: "person".to_owned(),
        log,
        problem: None,
        by_key: false,
    };
    store::write(home, &kept, &KeyId::of(&own.public())).unwrap();
    let (trust, inbox) = super::handle();
    let (mailbox, mut told) = mpsc::channel(8);
    tokio::spawn(async move { while told.recv().await.is_some() {} });
    let (mail, said) = mpsc::channel(256);
    let (_ended, done) = watch::channel(false);
    let logger = Logger::from_env(None);
    let (no_token, token) = watch::channel(None);
    let (signed_out, account) = watch::channel(AuthSnapshot::signed_out());
    let setup = TrustSetup {
        inbox,
        home: home.to_path_buf(),
        log: logger,
        mailbox,
        relay: RelayUrl::try_from("https://relay.test".to_owned()).unwrap(),
        token,
        account,
        device: Arc::new(own),
        identity: Arc::new(KeyPair::from_secret(&[7; 32])),
        link: LinkHandle { mail, done },
        follow: crate::watch::AccessFollow {
            home: home.to_path_buf(),
            env: BTreeMap::new(),
            log: logger,
            serve: true,
            kept: None,
            wall: || 0,
        },
        admission: Admission::Log,
        renew: crate::account::Renewer::new(mpsc::channel(1).0),
    };
    drop(super::start(setup));
    Running {
        trust,
        link: said,
        _signed_out: (no_token, signed_out),
    }
}

/// The relay's word of a new request number `n`, each of a device of its own.
async fn asks(trust: &TrustHandle, n: u8) {
    let key = DeviceKey::from_seed(&[n; 32]);
    let request = Frame::Req(Request {
        rid: [n; 16],
        sign: key.public(),
        noise: [n; 32],
        name: Text::new("vps", Limit::Name).unwrap(),
        platform: Text::new("linux", Limit::Platform).unwrap(),
        commit: [n; 32],
    });
    let from = KeyId::of(&key.public()).to_string();
    let mut frame: serde_json::Value = serde_json::from_str(&request.write()).unwrap();
    let fields = frame.pointer_mut("/enroll/req").unwrap();
    (fields.as_object_mut().unwrap()).insert("from".to_owned(), from.into());
    trust.relay(frame.to_string()).await;
}

/// The requests listed, as a person or an app looks at them.
async fn listed(trust: &TrustHandle) -> usize {
    let answer = trust.ask(TrustAsk::Requests).await;
    let AccountAnswer::Requests(requests) = answer else {
        panic!("{answer:?}");
    };
    requests.requests.len()
}

/// What the keeper said on the link so far: the requests answered, and those declined as busy.
fn said(link: &mut mpsc::Receiver<KeeperMail>) -> (usize, usize) {
    let frames: Vec<Frame> = std::iter::from_fn(|| link.try_recv().ok())
        .map(|mail| {
            let KeeperMail::Say(text) = mail else {
                panic!("{mail:?}");
            };
            frames::read(&text).unwrap().frame
        })
        .collect();
    let count = |which: fn(&Frame) -> bool| frames.iter().filter(|frame| which(frame)).count();
    let busy =
        |frame: &Frame| matches!(frame, Frame::Cancel { reason, .. } if *reason == Reason::Busy);
    let answered = |frame: &Frame| matches!(frame, Frame::Acc { .. });
    assert_eq!(count(answered) + count(busy), frames.len(), "{frames:?}");
    (count(answered), count(busy))
}

/// "a machine answers at most eight new requests in five minutes, however each ends; past them
/// it says it is busy, and it answers again as the time has passed"
#[tokio::test(start_paused = true)]
async fn eight_requests_are_answered_in_the_time_one_may_take() {
    let home = tempfile::TempDir::new().unwrap();
    let mut keeper = keeper(home.path());
    for n in 10..74 {
        asks(&keeper.trust, n).await;
        listed(&keeper.trust).await;
        let rid = [n; 16];
        let reason = Reason::User;
        keeper
            .trust
            .relay(Frame::Cancel { rid, reason }.write())
            .await;
        assert_eq!(listed(&keeper.trust).await, 0);
    }
    assert_eq!(said(&mut keeper.link), (8, 56));
    tokio::time::advance(WHOLE).await;
    asks(&keeper.trust, 80).await;
    assert_eq!(listed(&keeper.trust).await, 1);
    assert_eq!(said(&mut keeper.link), (1, 0));
}

/// "requests that came before anyone looked: eight are answered as they are listed, each once
/// however often it is listed, and the rest are declined"
#[tokio::test(start_paused = true)]
async fn requests_held_past_the_eight_are_declined_as_they_are_listed() {
    let home = tempfile::TempDir::new().unwrap();
    let mut keeper = keeper(home.path());
    for n in 10..22 {
        asks(&keeper.trust, n).await;
    }
    assert_eq!(listed(&keeper.trust).await, 8);
    assert_eq!(listed(&keeper.trust).await, 8);
    assert_eq!(said(&mut keeper.link), (8, 4));
}
