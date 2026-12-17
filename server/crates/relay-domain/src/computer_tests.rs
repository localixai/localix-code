//! Unit tests of the account's computers: the words a hello may say, a row made from a link, and
//! which rows give way to a new machine past the account's most.

use super::{Admission, Computer, Platform, gives_way};
use crate::{DeviceId, Hello};
use alloc::string::String;
use alloc::vec;
use alloc::vec::Vec;

fn device(n: u8) -> DeviceId {
    DeviceId::of_id(&[n; 16])
}

fn row(n: u8, seen: u64) -> Computer {
    let hello = Hello::new("box", "box.local", "0.9.0", [n; 32]).unwrap();
    Computer::linked(device(n), &hello, None, seen)
}

#[test]
fn admission_is_one_of_two_words_and_absent_means_log() {
    let read: Vec<_> = ["account", "log", "Account", ""]
        .into_iter()
        .map(Admission::parse)
        .collect();
    assert_eq!(
        read,
        [Some(Admission::Account), Some(Admission::Log), None, None]
    );
    assert_eq!(Admission::default(), Admission::Log);
    let back: Vec<_> = [Admission::Log, Admission::Account]
        .into_iter()
        .map(|a| Admission::parse(a.label()))
        .collect();
    assert_eq!(back, [Some(Admission::Log), Some(Admission::Account)]);
}

#[test]
fn only_a_machine_admitting_by_the_log_heeds_it() {
    assert!(Admission::Log.heeds_log());
    assert!(!Admission::Account.heeds_log());
}

#[test]
fn a_platform_is_one_of_the_four_words() {
    let all = [
        Platform::Macos,
        Platform::Linux,
        Platform::Windows,
        Platform::Android,
    ];
    let words: Vec<&str> = all.iter().map(|p| p.label()).collect();
    assert_eq!(words, ["macos", "linux", "windows", "android"]);
    for p in all {
        assert_eq!(Platform::parse(p.label()), Some(p));
    }
    assert_eq!(Platform::parse("ios"), None);
    assert_eq!(Platform::parse("browser"), None);
}

#[test]
fn a_row_made_from_a_link_says_what_its_hello_said_with_remote_on() {
    let hello = Hello::new("Desk", "desk.local", "1.2.0", [9; 32])
        .unwrap()
        .admitting(Admission::Account, Some(Platform::Macos));
    let grant = Some(String::from("g-1"));
    let row = Computer::linked(device(1), &hello, grant.clone(), 1_700_000_000);
    assert_eq!(row.device, device(1));
    assert_eq!(
        (
            row.name.as_str(),
            row.hostname.as_str(),
            row.version.as_str()
        ),
        ("Desk", "desk.local", "1.2.0")
    );
    assert_eq!(row.platform, Some(Platform::Macos));
    assert_eq!(row.admission, Admission::Account);
    assert!(row.remote);
    assert_eq!(row.seen, 1_700_000_000);
    assert_eq!(row.grant, grant);
}

#[test]
fn a_hello_that_says_nothing_of_admission_is_log_with_no_platform() {
    let hello = Hello::new("n", "h", "v", [0; 32]).unwrap();
    assert_eq!(hello.admission(), Admission::Log);
    assert_eq!(hello.platform(), None);
}

#[test]
fn below_the_most_no_row_gives_way() {
    let rows = vec![row(1, 10), row(2, 20)];
    assert_eq!(gives_way(&rows, &device(3), &[], 3), Vec::<DeviceId>::new());
}

#[test]
fn a_machine_already_listed_takes_no_ones_place() {
    let rows = vec![row(1, 10), row(2, 20)];
    assert_eq!(gives_way(&rows, &device(2), &[], 2), Vec::<DeviceId>::new());
}

#[test]
fn past_the_most_the_oldest_row_off_its_link_gives_way() {
    let rows = vec![row(1, 10), row(2, 5), row(3, 30)];
    // The oldest is 2, but it holds its link: 1 is the oldest away.
    assert_eq!(gives_way(&rows, &device(4), &[device(2)], 3), [device(1)]);
    assert_eq!(gives_way(&rows, &device(4), &[], 3), [device(2)]);
}

#[test]
fn rows_past_a_lowered_most_all_give_way_oldest_first() {
    let rows = vec![row(1, 10), row(2, 5), row(3, 30), row(4, 1)];
    assert_eq!(
        gives_way(&rows, &device(5), &[device(3)], 2),
        [device(4), device(2), device(1)]
    );
}
