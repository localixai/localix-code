//! How far ahead a sender may go (`docs/channels.md`, "Credit", "Files"): a channel started within
//! the window its opener asked for, a window widened for a long link and narrowed again.

#![allow(clippy::unwrap_used, clippy::expect_used, reason = "test code")]

use localixd_channels::{Class, Event, INITIAL_WINDOW, Role, Session};

/// Moves every record each way until neither side has anything to send; the bytes that came to the
/// device.
fn pump(device: &mut Session, machine: &mut Session) -> usize {
    let mut came = 0;
    loop {
        let (to_machine, to_device) = (device.next_record(), machine.next_record());
        if to_machine.is_none() && to_device.is_none() {
            return came;
        }
        to_machine.map(|record| machine.receive(&record).unwrap());
        let heard = to_device.map(|record| device.receive(&record).unwrap());
        for event in heard.unwrap_or_default() {
            if let Event::Data { bytes, .. } = event {
                came += bytes.len();
            }
        }
    }
}

/// "`window` bytes come before the device's first `CREDIT`": what it granted beside its `OPEN`
/// stands beside them.
#[test]
fn a_channel_starts_within_the_window_its_opener_asked_for() {
    for (window, granted) in [(1_000_u32, 0_u32), (1_000, 5_000), (INITIAL_WINDOW, 7)] {
        let (mut device, mut machine) = (Session::new(Role::Device), Session::new(Role::Machine));
        let id = device.open("files", b"{}", Class::Bulk).unwrap();
        if granted > 0 {
            device.widen(id, granted);
        }
        pump(&mut device, &mut machine);
        machine.start_within(id, window);
        machine.accept(id, b"", Class::Bulk).unwrap();
        machine.send(id, &vec![7; 600_000]).unwrap();
        let first = pump(&mut device, &mut machine);
        assert_eq!(first, usize::try_from(window + granted).unwrap());
        device.widen(id, 100);
        assert_eq!(pump(&mut device, &mut machine), 100);
    }
}

/// A window widened stays wider as bytes are taken, and is narrowed again by granting back less.
#[test]
fn a_window_is_widened_and_narrowed_again() {
    let (mut device, mut machine) = (Session::new(Role::Device), Session::new(Role::Machine));
    let id = device.open("acp", b"{}", Class::Interactive).unwrap();
    pump(&mut device, &mut machine);
    machine.accept(id, b"", Class::Interactive).unwrap();
    machine.send(id, &vec![1; 4_000_000]).unwrap();
    let first = usize::try_from(INITIAL_WINDOW).unwrap();
    assert_eq!(pump(&mut device, &mut machine), first);
    device.widen(id, 100_000);
    assert_eq!(pump(&mut device, &mut machine), 100_000);
    // All of it taken, all of it comes again.
    device.consumed(id, first + 100_000);
    assert_eq!(pump(&mut device, &mut machine), first + 100_000);
    // Narrowed, the same taken gives back so many fewer; wider again before that, nothing is owed.
    device.narrow(id, 100_000);
    device.consumed(id, first + 100_000);
    assert_eq!(pump(&mut device, &mut machine), first);
    device.narrow(id, 50_000);
    device.widen(id, 50_000);
    assert_eq!(pump(&mut device, &mut machine), 0);
    device.consumed(id, first);
    assert_eq!(pump(&mut device, &mut machine), first);
}
