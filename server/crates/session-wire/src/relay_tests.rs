//! Unit tests of the relay's wire: the asks as the relay reads them, its answers read back.

use super::{read_renewed, read_ticket, ticket_ask_body};
use session_domain::{DeviceId, Purpose};

#[test]
fn the_asks_and_answers_of_the_relay() {
    let device = DeviceId::parse("0123456789abcdef0123456789abcdef").unwrap();
    assert_eq!(
        ticket_ask_body(&Purpose::Connect(device)),
        br#"{"device":"0123456789abcdef0123456789abcdef","purpose":"connect"}"#.to_vec()
    );
    assert_eq!(
        read_ticket(br#"{"ticket":"abc","expires_in":30}"#),
        Some((String::from("abc"), 30))
    );
    assert_eq!(read_ticket(br#"{"ticket":""}"#), None);
    assert_eq!(read_renewed(br#"{"exp":42}"#), Some(42));
}
