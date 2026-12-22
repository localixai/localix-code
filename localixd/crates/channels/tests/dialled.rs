//! A device's `acp` channel with a bound of its own on what the machine sends it: a message within
//! it comes whole, a larger one ends the channel `413`, deflated or not.

#![allow(clippy::unwrap_used, clippy::panic, reason = "test code")]

use localixd_channels::{ACP, Class, Delivered, Dialled, Endpoint, Heard, Role};

const MIB: usize = 1 << 20;

/// What a device that takes messages of at most 10 MiB hears of one of `body` the machine sends,
/// and what the machine hears back.
fn sent(body: &[u8]) -> (Vec<Heard>, Vec<Delivered>) {
    let mut machine = Endpoint::new(Role::Machine);
    let (mut device, first) = Dialled::open_taking((b"", b"{}"), 10 * MIB).unwrap();
    let Some(Delivered::Opened { id, .. }) = machine.receive(&first).unwrap().into_iter().next()
    else {
        panic!("no channel opened");
    };
    machine.accept(id, (b"", Class::Interactive), ACP).unwrap();
    let answer = machine.session().next_record().unwrap();
    device.answered(&answer).unwrap();
    machine.send_message(id, body).unwrap();
    let (mut heard, mut told) = (Vec::new(), Vec::new());
    loop {
        let mut moved = false;
        while let Some(record) = machine.session().next_record() {
            heard.extend(device.receive(&record).unwrap());
            moved = true;
        }
        while let Some(record) = device.next_record() {
            told.extend(machine.receive(&record).unwrap());
            moved = true;
        }
        if !moved {
            return (heard, told);
        }
    }
}

#[test]
fn a_message_past_the_devices_own_bound_ends_the_channel() {
    let within = vec![b'0'; 9 * MIB];
    let (heard, _) = sent(&within);
    assert_eq!(heard.len(), 1);
    assert!(matches!(&heard[0], Heard::Line(line) if *line == within));

    // Deflated it is a few KiB; what counts is what it inflates to.
    let (heard, told) = sent(&vec![b'0'; 11 * MIB]);
    assert_eq!(heard.len(), 1);
    assert!(matches!(heard[0], Heard::Ended), "11 MiB was delivered");
    assert!(
        told.iter()
            .any(|one| matches!(one, Delivered::Closed { code: 413, .. })),
        "{told:?}"
    );
}
