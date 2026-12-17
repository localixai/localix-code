//! Unit tests of the account's computers on the wire: the list in the shape a client reads, a
//! computer on its link with its Noise key and `since`, one away without them; and the body of
//! `PUT /v1/machines/self` read strictly.

use super::{computers_json, read_remote};
use relay_domain::{Admission, Computer, DeviceId, Hello, MachineView, Platform};

fn row() -> Computer {
    let hello = Hello::new("Desk", "desk.local", "0.9.0", [0; 32])
        .unwrap()
        .admitting(Admission::Account, Some(Platform::Linux));
    let device = DeviceId::parse("34750f98bd59fcfc946da45aaabe933b").unwrap();
    Computer::linked(device, &hello, Some("g".into()), 1_765_000_100)
}

#[test]
fn a_computer_on_its_link_is_online_with_its_noise_key_and_since() {
    let computer = row();
    let view = MachineView {
        device: computer.device.clone(),
        hello: Hello::new("Desk", "desk.local", "0.9.0", [0; 32]).unwrap(),
        since: 1_765_000_000,
    };
    assert_eq!(
        computers_json(&[(computer, Some(view))]),
        concat!(
            r#"[{"admission":"account","device":"34750f98bd59fcfc946da45aaabe933b","#,
            r#""hostname":"desk.local","name":"Desk","#,
            r#""noise":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","online":true,"#,
            r#""platform":"linux","remote":true,"seen":1765000100,"since":1765000000,"#,
            r#""version":"0.9.0"}]"#
        )
    );
}

#[test]
fn a_computer_away_is_offline_without_noise_or_since_and_a_platform_unsaid_is_null() {
    let mut computer = row();
    computer.remote = false;
    computer.platform = None;
    computer.admission = Admission::Log;
    assert_eq!(
        computers_json(&[(computer, None)]),
        concat!(
            r#"[{"admission":"log","device":"34750f98bd59fcfc946da45aaabe933b","#,
            r#""hostname":"desk.local","name":"Desk","online":false,"platform":null,"#,
            r#""remote":false,"seen":1765000100,"version":"0.9.0"}]"#
        )
    );
    assert_eq!(computers_json(&[]), "[]");
}

#[test]
fn the_remote_switch_reads_from_exactly_one_boolean_member() {
    assert_eq!(read_remote(br#"{"remote":false}"#), Some(false));
    assert_eq!(read_remote(br#"{"remote":true}"#), Some(true));
    assert_eq!(read_remote(br#"{"remote":"off"}"#), None);
    assert_eq!(read_remote(br#"{"remote":true,"more":1}"#), None);
    assert_eq!(read_remote(br"{}"), None);
    assert_eq!(read_remote(b"not json"), None);
    let long = format!(r#"{{"remote":true}}{}"#, " ".repeat(1024));
    assert_eq!(read_remote(long.as_bytes()), None);
}
