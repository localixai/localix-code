//! Unit tests of the memory store: a flow is taken once; a second lease on a session waits for
//! the first and then reads its rotated token; ending a session by its sid or account; a lease
//! on a session that ended meanwhile writes nothing.

use super::MemoryStore;
use session_application::{LeaseResult, SessionStore};
use session_domain::{Account, Flow, Profile, ReturnPath, Session, SessionId, Sid, Sub, Timestamp};
use std::time::Duration;

fn session(id: u8, sid: &str) -> Session {
    Session {
        id: SessionId::from_bytes([id; 16]),
        account: Account {
            issuer: String::from("https://id"),
            sub: Sub::new("ada"),
        },
        sid: Sid::new(sid),
        sealed: vec![id],
        profile: Profile::default(),
        began: Timestamp::from_secs(100),
        used: Timestamp::from_secs(100),
        profiled: Timestamp::from_secs(100),
    }
}

const ZERO: (Timestamp, Timestamp) = (Timestamp::from_secs(0), Timestamp::from_secs(0));

#[tokio::test]
async fn a_flow_is_taken_once() {
    let store = MemoryStore::default();
    let flow = Flow {
        state: String::from("s"),
        nonce: String::new(),
        verifier: String::new(),
        back: ReturnPath::parse(None),
        quiet: false,
        began: Timestamp::from_secs(5),
    };
    store
        .put_flow([1; 32], flow.clone(), Timestamp::from_secs(0))
        .await
        .unwrap();
    assert_eq!(store.take_flow([1; 32]).await.unwrap(), Some(flow));
    assert_eq!(store.take_flow([1; 32]).await.unwrap(), None);
}

#[tokio::test]
async fn a_second_lease_waits_for_the_first_and_reads_its_token() {
    let store = std::sync::Arc::new(MemoryStore::default());
    store
        .put_session([1; 32], session(1, "s1"), ZERO)
        .await
        .unwrap();
    let id = SessionId::from_bytes([1; 16]);
    let now = Timestamp::from_secs(200);
    let until = Timestamp::from_secs(230);
    let LeaseResult::Acquired(first) = store.lease(&id, "w1", now, until).await.unwrap() else {
        panic!("expected acquired lease");
    };
    let (other, id2) = (std::sync::Arc::clone(&store), id.clone());
    let second = tokio::spawn(async move {
        let LeaseResult::Acquired(lease) = other.lease(&id2, "w1", now, until).await.unwrap()
        else {
            panic!("expected second lease after first commits");
        };
        lease.sealed().to_vec()
    });
    assert!(
        tokio::time::timeout(Duration::from_millis(50), async {
            while !second.is_finished() {
                tokio::task::yield_now().await;
            }
        })
        .await
        .is_err(),
        "the second lease did not wait"
    );
    drop(first.commit(vec![9], None).await.unwrap());
    assert_eq!(second.await.unwrap(), vec![9]);
}

#[tokio::test]
async fn sessions_end_by_sid_or_account() {
    let store = MemoryStore::default();
    store
        .put_session([1; 32], session(1, "s1"), ZERO)
        .await
        .unwrap();
    store
        .put_session([2; 32], session(2, "s2"), ZERO)
        .await
        .unwrap();
    let now = Timestamp::from_secs(200);
    let ended = store.end_sid("https://id", &Sid::new("s1")).await.unwrap();
    assert_eq!(ended.len(), 1);
    assert_eq!(ended[0].id, SessionId::from_bytes([1; 16]));
    assert!(store.session([2; 32]).await.unwrap().is_some());
    assert_eq!(
        store
            .end_sub("https://id", &Sub::new("ada"))
            .await
            .unwrap()
            .len(),
        1
    );
    assert!(matches!(
        store
            .lease(
                &SessionId::from_bytes([2; 16]),
                "w1",
                now,
                Timestamp::from_secs(230),
            )
            .await
            .unwrap(),
        LeaseResult::Gone
    ));
}

#[tokio::test]
async fn a_lease_on_a_session_that_ended_writes_nothing_and_ends_nothing() {
    let store = MemoryStore::default();
    let id = SessionId::from_bytes([7; 16]);
    store
        .put_session([7; 32], session(7, "s7"), ZERO)
        .await
        .unwrap();
    let (now, until) = (Timestamp::from_secs(100), Timestamp::from_secs(130));
    let LeaseResult::Acquired(held) = store.lease(&id, "w1", now, until).await.unwrap() else {
        panic!("expected the lease");
    };
    // Signing out does not wait for a refresh: the row goes while the lease is held.
    assert!(store.end(&id).await.unwrap().is_some());
    assert!(held.commit(vec![9], Some([1; 32])).await.is_err());
    assert!(store.session([7; 32]).await.unwrap().is_none());
    let LeaseResult::Gone = store.lease(&id, "w2", now, until).await.unwrap() else {
        panic!("an ended session gives no lease");
    };
}
