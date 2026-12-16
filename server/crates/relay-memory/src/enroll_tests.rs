//! Unit tests of the enrollments in memory: a request written over the revision before its own
//! only, apart by account, forgotten once past its time, and bounds compared the same way.

use super::Enrolled;
use relay_domain::{Bounds, DeviceId, EnrollRules, Enrollment, Span, Sub, Timestamp};

const RULES: EnrollRules = EnrollRules {
    request_ttl: Span::from_secs(300),
    window: Span::from_secs(600),
    block: Span::from_secs(3600),
    requests_most: 10,
    requests_per_device_most: 5,
    refusals_most: 3,
    reveal: Span::from_secs(60),
    outcome: Span::from_secs(600),
};

fn request() -> Enrollment {
    let from = DeviceId::of_id(&[9; 16]);
    Enrollment::new(
        &RULES,
        ([1; 16], from),
        String::from("req"),
        Timestamp::from_secs(0),
    )
}

#[test]
fn a_request_is_written_only_over_the_revision_before_it() {
    let (mut held, me) = (Enrolled::default(), Sub::new("a"));
    let mut e = request();
    assert!(held.fits(&me, &e, None));
    held.keep(&me, &e, None);
    assert!(!held.fits(&me, &e, None));
    e.revision = 2;
    assert!(held.fits(&me, &e, None));
    assert!(!held.fits(&Sub::new("b"), &e, None));
    let bounds = Bounds {
        revision: 2,
        ..Bounds::default()
    };
    assert!(!held.fits(&me, &e, Some(&bounds)));
}

#[test]
fn a_request_past_its_time_is_forgotten_when_read() {
    let (mut held, me) = (Enrolled::default(), Sub::new("a"));
    held.keep(&me, &request(), None);
    assert_eq!(held.of(&me, Timestamp::from_secs(899)).len(), 1);
    assert_eq!(held.of(&me, Timestamp::from_secs(900)).len(), 0);
    assert!(held.get(&[1; 16]).is_none());
}
