//! Unit tests of guests: a nameplate is held by a linked machine only, until its moment, taken by
//! the first socket and never routed twice, withdrawn by its own machine alone, gone with the link
//! that held it and bounded per machine; a guest's stream counts against the machine's limit and
//! its own key's.

use super::{NAMEPLATES_MOST, Nameplate};
use crate::{
    Arrival, ConnId, DeviceId, Handles, Hello, Limits, Moment, Refused, Registry, Route, StreamId,
    Sub,
};

struct Plain;

impl Handles for Plain {
    type Link = u64;
    type Spare = u64;
    type Deliver = u64;
}

const LIMITS: Limits = Limits {
    streams_per_device: 2,
    machines_per_account: 4,
};

fn device(n: u8) -> DeviceId {
    DeviceId::of_key_digest(&[n; 32])
}

fn plate(n: u8) -> Nameplate {
    Nameplate::parse(&alloc::format!("{n:02x}").repeat(16)).unwrap()
}

fn at(ms: u64) -> Moment {
    Moment::from_millis(ms)
}

fn linked(devices: &[u8]) -> Registry<Plain> {
    let mut registry = Registry::<Plain>::new(LIMITS);
    for (i, n) in devices.iter().enumerate() {
        let conn = u64::try_from(i).unwrap() + 10;
        let arrival = Arrival {
            grant: None,
            account: Sub::new("a"),
            device: device(*n),
            conn: ConnId::new(conn),
            hello: Hello::new("name", "host", "1.0.0", [*n; 32]).unwrap(),
            since: 7,
            link: conn,
        };
        registry.link(arrival).unwrap();
    }
    registry
}

fn id(n: u8) -> StreamId {
    StreamId::from_random(&[n; 16])
}

#[test]
fn a_nameplate_is_32_lowercase_hex_digits() {
    assert!(Nameplate::parse("0121137c3eb14b8d52a51d92c8b59e12").is_some());
    for bad in [
        "",
        "0121137c3eb14b8d52a51d92c8b59e1",
        "0121137C3EB14B8D52A51D92C8B59E12",
        "0121137c3eb14b8d52a51d92c8b59e1z",
        "0121137c3eb14b8d52a51d92c8b59e120",
    ] {
        assert!(Nameplate::parse(bad).is_none(), "{bad}");
    }
}

#[test]
fn the_first_socket_takes_a_held_nameplate_and_no_second_is_routed() {
    let mut registry = linked(&[1]);
    assert!(registry.hold(&device(1), plate(7), (at(1000), at(0))));
    assert_eq!(registry.take_nameplate(&plate(7), at(10)), Some(device(1)));
    assert_eq!(registry.take_nameplate(&plate(7), at(10)), None);
}

#[test]
fn a_nameplate_past_its_moment_routes_nothing() {
    let mut registry = linked(&[1]);
    registry.hold(&device(1), plate(7), (at(1000), at(0)));
    assert_eq!(registry.take_nameplate(&plate(7), at(1000)), None);
}

#[test]
fn only_a_machine_on_its_link_holds_and_only_it_withdraws() {
    let mut registry = linked(&[1, 2]);
    assert!(!registry.hold(&device(3), plate(7), (at(1000), at(0))));
    registry.hold(&device(1), plate(7), (at(1000), at(0)));
    registry.withdraw(&device(2), &plate(7));
    registry.withdraw(&device(1), &plate(8));
    assert!(registry.hold(&device(1), plate(8), (at(1000), at(0))));
    registry.withdraw(&device(1), &plate(7));
    assert_eq!(registry.take_nameplate(&plate(7), at(1)), None);
    assert_eq!(registry.take_nameplate(&plate(8), at(1)), Some(device(1)));
}

#[test]
fn a_link_s_nameplates_go_with_it() {
    let mut registry = linked(&[1]);
    registry.hold(&device(1), plate(7), (at(1000), at(0)));
    assert!(registry.unlink(&device(1), ConnId::new(10)).is_some());
    assert_eq!(registry.take_nameplate(&plate(7), at(1)), None);
}

#[test]
fn a_machine_holds_at_most_its_bound_and_passed_ones_make_room() {
    let mut registry = linked(&[1]);
    let most = u8::try_from(NAMEPLATES_MOST).unwrap();
    for n in 0..most {
        assert!(registry.hold(&device(1), plate(n), (at(100), at(0))));
    }
    assert!(!registry.hold(&device(1), plate(most), (at(100), at(0))));
    // One held already is held again with its new moment.
    assert!(registry.hold(&device(1), plate(0), (at(500), at(0))));
    // Once the others passed, there is room again.
    assert!(registry.hold(&device(1), plate(most), (at(900), at(200))));
    assert_eq!(registry.take_nameplate(&plate(0), at(300)), Some(device(1)));
}

#[test]
fn a_guest_s_streams_count_on_the_machine_and_on_the_guest() {
    let mut registry = linked(&[1]);
    let guest = device(9);
    assert!(matches!(
        registry.connect_guest(&device(1), &guest, id(1), 1),
        Ok(Route::Open(10))
    ));
    assert!(registry.connect_guest(&device(1), &guest, id(2), 2).is_ok());
    assert_eq!(
        registry.connect_guest(&device(1), &guest, id(3), 3).err(),
        Some(Refused::Limited)
    );
    assert_eq!(
        registry
            .connect_guest(&device(2), &device(8), id(4), 4)
            .err(),
        Some(Refused::Offline)
    );
    assert_eq!(registry.account_of(&device(1)), Some(&Sub::new("a")));
}

#[test]
fn another_device_cannot_overwrite_a_live_nameplate_but_can_take_an_expired_one() {
    let mut registry = linked(&[1, 2]);
    assert!(registry.hold(&device(1), plate(7), (at(1000), at(0))));
    // While live, device 2 cannot hijack device 1's nameplate.
    assert!(!registry.hold(&device(2), plate(7), (at(2000), at(500))));
    assert_eq!(registry.take_nameplate(&plate(7), at(500)), Some(device(1)));
    // Once expired, device 2 may claim the same nameplate cleanly.
    assert!(registry.hold(&device(1), plate(8), (at(1000), at(0))));
    assert!(registry.hold(&device(2), plate(8), (at(2000), at(1000))));
    assert_eq!(
        registry.take_nameplate(&plate(8), at(1500)),
        Some(device(2))
    );
}
