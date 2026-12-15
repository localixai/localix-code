//! Unit tests of a ticket's wire: each purpose read, anything else nothing, the answer's shape,
//! and the ticket read back from a socket's query.

use super::{read_ticket, read_ticket_ask, ticket_json};
use relay_domain::{DeviceId, Purpose};

const MACHINE: &str = "34750f98bd59fcfc946da45aaabe933b";

#[test]
fn a_ticket_is_asked_to_enrol_or_to_reach_one_machine() {
    assert_eq!(
        read_ticket_ask(br#"{"purpose":"enroll"}"#),
        Some(Purpose::Enroll)
    );
    let connect = format!(r#"{{"purpose":"connect","device":"{MACHINE}"}}"#);
    assert_eq!(
        read_ticket_ask(connect.as_bytes()),
        Some(Purpose::Connect(DeviceId::parse(MACHINE).unwrap()))
    );
    for bad in [
        r#"{"purpose":"connect"}"#.to_owned(),
        r#"{"purpose":"connect","device":"nope"}"#.to_owned(),
        format!(r#"{{"purpose":"enroll","device":"{MACHINE}"}}"#),
        r#"{"purpose":"link"}"#.to_owned(),
        r#"{"purpose":"enroll","more":1}"#.to_owned(),
        "[]".to_owned(),
        format!(r#"{{"purpose":"enroll","pad":"{}"}}"#, "x".repeat(2000)),
    ] {
        assert_eq!(read_ticket_ask(bad.as_bytes()), None, "{bad}");
    }
}

#[test]
fn a_ticket_is_answered_and_read_back_from_a_query() {
    let answer = ticket_json(&[2; 32], 30);
    assert_eq!(
        answer,
        r#"{"expires_in":30,"ticket":"AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI"}"#
    );
    let query = "ticket=AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI";
    assert_eq!(read_ticket(query), Some([2; 32]));
    assert_eq!(read_ticket(&format!("a=b&{query}")), Some([2; 32]));
    assert_eq!(read_ticket("ticket=AgIC"), None);
    assert_eq!(read_ticket("other=1"), None);
}
