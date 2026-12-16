//! Unit tests of a session's life: idle after its last use, max after it began, whichever first.

use super::{Life, Session};
use crate::{Account, Profile, Seconds, SessionId, Sid, Sub, Timestamp};
use alloc::string::String;
use alloc::vec::Vec;

fn session(began: u64, used: u64) -> Session {
    Session {
        id: SessionId::from_bytes([7; 16]),
        account: Account {
            issuer: String::from("https://id"),
            sub: Sub::new("ada"),
        },
        sid: Sid::new("s1"),
        sealed: Vec::new(),
        profile: Profile::default(),
        began: Timestamp::from_secs(began),
        used: Timestamp::from_secs(used),
        profiled: Timestamp::from_secs(began),
    }
}

const LIFE: Life = Life {
    idle: Seconds::new(30),
    max: Seconds::new(90),
};

#[test]
fn a_session_ends_idle_after_its_last_use_or_max_after_it_began() {
    assert_eq!(session(0, 10).ends(LIFE), Timestamp::from_secs(40));
    assert_eq!(session(0, 80).ends(LIFE), Timestamp::from_secs(90));
    assert!(session(0, 10).is_live(Timestamp::from_secs(39), LIFE));
    assert!(!session(0, 10).is_live(Timestamp::from_secs(40), LIFE));
    assert_eq!(
        session(0, 10).left(Timestamp::from_secs(25), LIFE),
        Seconds::new(15)
    );
}

#[test]
fn a_profile_is_stale_after_its_period() {
    let s = session(100, 100);
    assert!(!s.profile_is_stale(Timestamp::from_secs(199), Seconds::new(100)));
    assert!(s.profile_is_stale(Timestamp::from_secs(200), Seconds::new(100)));
}

#[test]
fn an_id_is_hex_and_its_short_form_is_eight_characters() {
    let id = SessionId::from_bytes([0xab; 16]);
    assert_eq!(id.as_str().len(), 32);
    assert_eq!(id.short(), "abababab");
}
