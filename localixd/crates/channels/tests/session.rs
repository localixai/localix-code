//! Two sessions, a device's and a machine's, passing records (`docs/channels.md`): channels open
//! and are answered, every byte given arrives once and in order on its channel however the
//! records cut it, credit holds a receiver that does not take, an interactive channel's data goes
//! before a bulk one's, and the limits and refusals of the document hold.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code"
)]

use std::collections::BTreeMap;

use localixd_channels::{
    CHANNELS_MOST, Class, Event, Frame, INITIAL_WINDOW, Protocol, Refused, Role, Session,
};
use proptest::prelude::*;

/// Moves every record each way until neither side has anything to send; the events each side
/// heard, the device's first.
fn pump(device: &mut Session, machine: &mut Session) -> (Vec<Event>, Vec<Event>) {
    let (mut heard_device, mut heard_machine) = (Vec::new(), Vec::new());
    loop {
        let mut moved = false;
        while let Some(record) = device.next_record() {
            heard_machine.extend(machine.receive(&record).unwrap());
            moved = true;
        }
        while let Some(record) = machine.next_record() {
            heard_device.extend(device.receive(&record).unwrap());
            moved = true;
        }
        if !moved {
            return (heard_device, heard_machine);
        }
    }
}

/// The bytes each channel delivered, in order.
fn delivered(events: &[Event]) -> BTreeMap<u32, Vec<u8>> {
    let mut out: BTreeMap<u32, Vec<u8>> = BTreeMap::new();
    for event in events {
        if let Event::Data { id, bytes } = event {
            out.entry(*id).or_default().extend(bytes);
        }
    }
    out
}

/// A device and a machine with `n` channels the device opened and the machine accepted.
fn opened(n: usize, class: Class) -> (Session, Session, Vec<u32>) {
    let (mut device, mut machine) = (Session::new(Role::Device), Session::new(Role::Machine));
    let ids: Vec<u32> = (0..n)
        .map(|_| device.open("tcp", b"{}", class).unwrap())
        .collect();
    let (_, heard) = pump(&mut device, &mut machine);
    for event in heard {
        let Event::Opened { id, .. } = event else {
            panic!("not an open: {event:?}")
        };
        machine.accept(id, b"", class).unwrap();
    }
    pump(&mut device, &mut machine);
    (device, machine, ids)
}

#[test]
fn a_channel_opens_is_answered_and_carries_both_ways() {
    let (mut device, mut machine) = (Session::new(Role::Device), Session::new(Role::Machine));
    let id = device.open("acp", b"{}", Class::Interactive).unwrap();
    assert_eq!(id, 1, "the device's first channel is 1");
    device.send(id, b"initialize").unwrap();
    let (_, heard) = pump(&mut device, &mut machine);
    assert_eq!(
        heard,
        vec![
            Event::Opened {
                id,
                service: "acp".into(),
                params: b"{}".to_vec()
            },
            Event::Data {
                id,
                bytes: b"initialize".to_vec()
            },
        ]
    );
    machine
        .accept(id, br#"{"ok":true}"#, Class::Interactive)
        .unwrap();
    machine.send(id, b"answer").unwrap();
    machine.end(id).unwrap();
    let (heard, _) = pump(&mut device, &mut machine);
    assert_eq!(
        heard,
        vec![
            Event::Accepted {
                id,
                params: br#"{"ok":true}"#.to_vec()
            },
            Event::Data {
                id,
                bytes: b"answer".to_vec()
            },
            Event::Ended { id },
        ]
    );
}

#[test]
fn a_receiver_that_does_not_take_holds_its_sender_at_the_window() {
    let (mut device, mut machine, ids) = opened(1, Class::Bulk);
    let id = ids[0];
    device.send(id, &vec![7; 1 << 20]).unwrap();
    let (_, heard) = pump(&mut device, &mut machine);
    let got = delivered(&heard).remove(&id).unwrap_or_default().len();
    assert_eq!(
        got, INITIAL_WINDOW as usize,
        "no more than the window before credit"
    );
    assert_eq!(device.credit(id), 0);
    machine.consumed(id, got);
    let (_, heard) = pump(&mut device, &mut machine);
    let more = delivered(&heard).remove(&id).unwrap_or_default().len();
    assert_eq!(
        more, INITIAL_WINDOW as usize,
        "taken bytes are granted back"
    );
}

#[test]
fn an_interactive_channels_data_goes_before_a_bulk_ones() {
    let (mut device, mut machine) = (Session::new(Role::Device), Session::new(Role::Machine));
    let bulk = device.open("files", b"{}", Class::Bulk).unwrap();
    let typing = device.open("acp", b"{}", Class::Interactive).unwrap();
    pump(&mut device, &mut machine);
    device.send(bulk, &vec![1; 200_000]).unwrap();
    device.send(typing, b"k").unwrap();
    let record = device.next_record().unwrap();
    let (first, _) = Frame::read(&record).unwrap();
    assert_eq!(
        first,
        Frame::Data {
            id: typing,
            bytes: b"k"
        }
    );
}

#[test]
fn ids_are_each_sides_parity_and_never_go_back() {
    let mut machine = Session::new(Role::Machine);
    let mut open = Vec::new();
    Frame::Open {
        id: 2,
        service: "acp",
        params: b"",
    }
    .write(&mut open)
    .unwrap();
    assert_eq!(
        machine.receive(&open),
        Err(Protocol::BadId(2)),
        "the machine's own parity"
    );
    let mut first = Vec::new();
    Frame::Open {
        id: 3,
        service: "acp",
        params: b"",
    }
    .write(&mut first)
    .unwrap();
    machine.receive(&first).unwrap();
    let mut back = Vec::new();
    Frame::Open {
        id: 1,
        service: "acp",
        params: b"",
    }
    .write(&mut back)
    .unwrap();
    assert_eq!(
        machine.receive(&back),
        Err(Protocol::BadId(1)),
        "an id below the last"
    );
    let mut never = Vec::new();
    Frame::Data { id: 9, bytes: b"x" }
        .write(&mut never)
        .unwrap();
    assert_eq!(machine.receive(&never), Err(Protocol::Unknown(9)));
}

#[test]
fn past_the_most_channels_an_open_is_refused_and_answered_429() {
    let (mut device, mut machine, _) = opened(CHANNELS_MOST, Class::Bulk);
    assert_eq!(device.open("tcp", b"", Class::Bulk), Err(Refused::TooMany));
    let mut open = Vec::new();
    Frame::Open {
        id: 2,
        service: "tcp",
        params: b"",
    }
    .write(&mut open)
    .unwrap();
    assert_eq!(device.receive(&open).unwrap(), Vec::<Event>::new());
    let record = device.next_record().unwrap();
    let (answer, _) = Frame::read(&record).unwrap();
    assert_eq!(
        answer,
        Frame::Reject {
            id: 2,
            code: 429,
            reason: "too many channels"
        }
    );
    let _ = &mut machine;
}

#[test]
fn going_away_stops_new_channels_and_lets_the_open_ones_go_on() {
    let (mut device, mut machine, ids) = opened(1, Class::Interactive);
    machine.go_away(503, "stopping");
    let (heard, _) = pump(&mut device, &mut machine);
    assert_eq!(
        heard,
        vec![Event::GoAway {
            code: 503,
            reason: "stopping".into()
        }]
    );
    assert_eq!(
        device.open("acp", b"", Class::Interactive),
        Err(Refused::GoingAway)
    );
    device.send(ids[0], b"still").unwrap();
    let (_, heard) = pump(&mut device, &mut machine);
    assert_eq!(delivered(&heard)[&ids[0]], b"still");
}

#[test]
fn a_ping_is_answered_with_its_bytes() {
    let (mut device, mut machine) = (Session::new(Role::Device), Session::new(Role::Machine));
    device.ping(*b"12345678");
    let (heard, _) = pump(&mut device, &mut machine);
    assert_eq!(heard, vec![Event::Pong(*b"12345678")]);
}

#[test]
fn data_past_the_credit_breaks_the_protocol() {
    let (_, mut machine, ids) = opened(1, Class::Bulk);
    let mut record = Vec::new();
    for _ in 0..(INITIAL_WINDOW as usize / 16_384) {
        Frame::Data {
            id: ids[0],
            bytes: &[0; 16_384],
        }
        .write(&mut record)
        .unwrap();
        machine.receive(&record).unwrap();
        record.clear();
    }
    Frame::Data {
        id: ids[0],
        bytes: b"x",
    }
    .write(&mut record)
    .unwrap();
    assert_eq!(machine.receive(&record), Err(Protocol::PastCredit(ids[0])));
}

proptest! {
    /// Whatever is given to whichever channel in whatever pieces, each channel delivers exactly
    /// its bytes in order, and no record breaks the protocol.
    #[test]
    fn every_byte_arrives_once_and_in_order(
        sends in proptest::collection::vec((0usize..4, 1usize..40_000), 1..40),
    ) {
        let (mut device, mut machine, ids) = opened(4, Class::Bulk);
        let mut expected: BTreeMap<u32, Vec<u8>> = BTreeMap::new();
        let mut got: BTreeMap<u32, Vec<u8>> = BTreeMap::new();
        for (step, (channel, length)) in sends.into_iter().enumerate() {
            let id = ids[channel];
            let bytes: Vec<u8> = (0..length).map(|i| u8::try_from((i + step) % 251).unwrap()).collect();
            device.send(id, &bytes).unwrap();
            expected.entry(id).or_default().extend(&bytes);
            let (_, heard) = pump(&mut device, &mut machine);
            for (id, bytes) in delivered(&heard) {
                machine.consumed(id, bytes.len());
                got.entry(id).or_default().extend(bytes);
            }
        }
        for _ in 0..64 {
            let (_, heard) = pump(&mut device, &mut machine);
            if heard.is_empty() { break; }
            for (id, bytes) in delivered(&heard) {
                machine.consumed(id, bytes.len());
                got.entry(id).or_default().extend(bytes);
            }
        }
        prop_assert_eq!(got, expected);
    }
}
