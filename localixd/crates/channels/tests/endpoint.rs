//! Two endpoints with their disciplines (`docs/channels.md`, "Disciplines"): an ACP channel opened
//! with its first message in the first record, a message far larger than the window delivered
//! whole, and a byte stream that holds its sender until its bytes are taken.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code"
)]

use localixd_channels::{Class, Delivered, Discipline, Endpoint, INITIAL_WINDOW, Role};

const ACP: Discipline = Discipline::Messages { deflate: true };

/// Moves every record each way until neither has more; what each heard, the device's first.
fn pump(device: &mut Endpoint, machine: &mut Endpoint) -> (Vec<Delivered>, Vec<Delivered>) {
    let (mut to_device, mut to_machine) = (Vec::new(), Vec::new());
    loop {
        let mut moved = false;
        while let Some(record) = device.session().next_record() {
            to_machine.extend(machine.receive(&record).unwrap());
            moved = true;
        }
        while let Some(record) = machine.session().next_record() {
            to_device.extend(device.receive(&record).unwrap());
            moved = true;
        }
        if !moved {
            return (to_device, to_machine);
        }
    }
}

#[test]
fn what_follows_the_first_message_in_its_record_is_heard_after_it() {
    let (mut device, mut machine) = (Endpoint::new(Role::Device), Endpoint::new(Role::Machine));
    let id = device
        .open(("acp", b"{}"), Class::Interactive, ACP)
        .unwrap();
    let said = [
        br#"{"method":"initialize"}"#.to_vec(),
        br#"{"id":1}"#.to_vec(),
    ];
    for body in &said {
        device.send_message(id, body).unwrap();
    }
    let first = device.session().next_record().unwrap();
    assert!(
        device.session().next_record().is_none(),
        "one record holds them all"
    );
    machine.receive(&first).unwrap();
    let early = machine.accept(id, (b"", Class::Interactive), ACP).unwrap();
    assert_eq!(
        early,
        said.map(|body| Delivered::Message { id, body }).to_vec(),
        "both, in their order"
    );
}

#[test]
fn the_first_record_opens_acp_with_its_first_message() {
    let (mut device, mut machine) = (Endpoint::new(Role::Device), Endpoint::new(Role::Machine));
    let id = device
        .open(("acp", b"{}"), Class::Interactive, ACP)
        .unwrap();
    let first_message = br#"{"method":"initialize"}"#.to_vec();
    device.send_message(id, &first_message).unwrap();
    let first = device.session().next_record().unwrap();
    assert!(
        device.session().next_record().is_none(),
        "one record holds both"
    );
    let opened = Delivered::Opened {
        id,
        service: "acp".into(),
        params: b"{}".to_vec(),
    };
    assert_eq!(machine.receive(&first).unwrap(), vec![opened]);
    let early = machine.accept(id, (b"", Class::Interactive), ACP).unwrap();
    let message = Delivered::Message {
        id,
        body: first_message,
    };
    assert_eq!(
        early,
        vec![message],
        "what came before the answer is delivered with it"
    );
}

#[test]
fn a_message_larger_than_the_window_arrives_whole() {
    let (mut device, mut machine) = (Endpoint::new(Role::Device), Endpoint::new(Role::Machine));
    let id = device.open(("acp", b""), Class::Interactive, ACP).unwrap();
    pump(&mut device, &mut machine);
    machine.accept(id, (b"", Class::Interactive), ACP).unwrap();
    let body: Vec<u8> = (0..3 * INITIAL_WINDOW).map(|i| (i % 253) as u8).collect();
    device.send_message(id, &body).unwrap();
    let (_, heard) = pump(&mut device, &mut machine);
    let messages: Vec<_> = heard
        .into_iter()
        .filter_map(|d| {
            if let Delivered::Message { body, .. } = d {
                Some(body)
            } else {
                None
            }
        })
        .collect();
    assert_eq!(messages, vec![body]);
}

#[test]
fn a_byte_stream_holds_its_sender_until_its_bytes_are_taken() {
    let (mut device, mut machine) = (Endpoint::new(Role::Device), Endpoint::new(Role::Machine));
    let id = device
        .open(
            ("tcp", br#"{"port":3000}"#),
            Class::Bulk,
            Discipline::Stream,
        )
        .unwrap();
    pump(&mut device, &mut machine);
    machine
        .accept(id, (b"", Class::Bulk), Discipline::Stream)
        .unwrap();
    device.session().send(id, &vec![9; 1 << 20]).unwrap();
    let (_, heard) = pump(&mut device, &mut machine);
    let got: usize = heard
        .iter()
        .map(|d| {
            if let Delivered::Bytes { bytes, .. } = d {
                bytes.len()
            } else {
                0
            }
        })
        .sum();
    assert_eq!(got, INITIAL_WINDOW as usize);
    machine.consumed(id, got);
    let (_, heard) = pump(&mut device, &mut machine);
    assert!(
        heard.iter().any(|d| matches!(d, Delivered::Bytes { .. })),
        "taken bytes let more come"
    );
}
