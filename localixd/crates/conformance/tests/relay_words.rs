//! What the daemon says to the relay, taken by the relay's own rules: the two are built apart and
//! must agree on the wire's bounds (`docs/link.md`, `server/docs/RELAY.md`).

#![allow(clippy::unwrap_used, reason = "test code: a failure is the test's")]

use localixd_contracts::relay::{Admission, Platform};
use localixd_link::frames::{Hello, hello};
use serde_json::Value;

#[test]
fn the_longest_hello_a_machine_says_is_one_the_relay_takes() {
    let long = "я".repeat(400);
    let said = hello(&Hello {
        name: long.clone(),
        hostname: long.clone(),
        version: long,
        noise: [7; 32],
        admission: Admission::Account,
        platform: Some(Platform::Linux),
    });
    let said: Value = serde_json::from_str(&said).unwrap();
    let text = |field: &str| said["hello"][field].as_str().unwrap();
    let taken = relay_domain::Hello::new(text("name"), text("hostname"), text("version"), [7; 32]);
    assert_eq!(taken.map(|_hello| ()), Ok(()));
}
