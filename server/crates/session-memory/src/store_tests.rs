//! Unit tests of the memory store: a flow is taken once; a second lease on a session waits for
//! the first and then reads its rotated token; ending a session by its sid or account.

use super::MemoryStore;
use session_application::SessionStore;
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
    let first = store.lease(&id).await.unwrap().unwrap();
    let (other, id2) = (std::sync::Arc::clone(&store), id.clone());
    let second =
        tokio::spawn(async move { other.lease(&id2).await.unwrap().unwrap().sealed().to_vec() });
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
    first.commit(vec![9]).await.unwrap();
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
    let ended = store.end_sid("https://id", &Sid::new("s1")).await.unwrap();
    assert_eq!(ended, vec![SessionId::from_bytes([1; 16])]);
    assert!(store.session([2; 32]).await.unwrap().is_some());
    assert_eq!(
        store
            .end_sub("https://id", &Sub::new("ada"))
            .await
            .unwrap()
            .len(),
        1
    );
    assert!(
        store
            .lease(&SessionId::from_bytes([2; 16]))
            .await
            .unwrap()
            .is_none()
    );
}
