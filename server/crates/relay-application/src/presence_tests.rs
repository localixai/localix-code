//! Unit tests of presence behind its locks: ids from the entropy port, a budget per device that
//! goes when its streams do, and the restart's spread.

use super::Presence;
use crate::ports::{Entropy, Ticks};
use relay_domain::Sub;
use relay_domain::{
    Arrival, ConnId, DeviceId, Handles, Hello, Limits, Moment, Pace, Party, Rate, Route, Span,
};
use std::sync::Arc;

struct Plain;

impl Handles for Plain {
    type Link = u64;
    type Spare = u64;
    type Deliver = u64;
}

struct Fixed;

impl Ticks for Fixed {
    fn now(&self) -> Moment {
        Moment::from_millis(0)
    }
}

impl Entropy for Fixed {
    fn bytes(&self) -> [u8; 32] {
        let mut out = [0; 32];
        out[7] = 25;
        out[15] = 0xab;
        out
    }
}

fn presence() -> Presence<Plain> {
    let limits = Limits {
        streams_per_device: 4,
        machines_per_account: 4,
    };
    let rate = Rate {
        per_second: 100,
        burst: 100,
    };
    Presence::new(limits, rate, Arc::new(Fixed), Arc::new(Fixed))
}

fn device(n: u8) -> DeviceId {
    DeviceId::of_key_digest(&[n; 32])
}

#[test]
fn ids_and_the_restart_spread_come_from_the_entropy_port() {
    let presence = presence();
    assert_eq!(
        presence.stream_id().as_str(),
        "000000000000001900000000000000ab"
    );
    assert_eq!(
        presence.restart_delay(Span::from_millis(10)),
        Span::from_millis(5)
    );
    assert_ne!(presence.conn(), presence.conn());
}

#[test]
fn a_device_s_budget_lasts_while_it_holds_a_stream() {
    let presence = presence();
    let hello = Hello::new("n", "h", "v", [0; 32]).unwrap();
    let account = Sub::new("a");
    let arrival = Arrival {
        grant: None,
        account: account.clone(),
        device: device(1),
        conn: ConnId::new(1),
        hello,
        since: 0,
        link: 9,
    };
    presence.link(arrival).unwrap();
    let id = presence.stream_id();
    let route = presence
        .connect(&account, (&device(1), &device(2)), id, 3)
        .unwrap();
    assert!(matches!(route, Route::Open(9)));
    assert_eq!(presence.link_of(&device(1)), Some(9));
    let client = Party::Member(account.clone(), device(2));
    let pace = |bytes| presence.pace_bucket(&presence.bucket(&client), bytes);
    assert_eq!(pace(100), Pace::Pass);
    assert!(matches!(pace(1), Pace::Wait { notice: true, .. }));
    presence.release(&Party::Member(account, device(1)), &client);
    assert_eq!(
        pace(100),
        Pace::Pass,
        "a new stream starts with a full budget"
    );
}
