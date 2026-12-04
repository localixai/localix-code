//! Tests of `client`.

use std::io::Write as _;
use std::os::unix::net::UnixStream;

use super::*;
use crate::wire::{Message, RpcError, code};

#[test]
fn a_connection_the_app_refused_is_reported_with_its_reason_not_as_another_protocol() {
    let (mut app, client) = UnixStream::pair().unwrap();
    let refusal = RpcError::new(code::UNAVAILABLE, "64 connections are open: try again");
    app.write_all(&Message::failed(Value::Null, refusal).encode(None))
        .unwrap();
    let notes: Notes = Arc::new(|_, _| {});
    let Err(why) = Client::over(client, &notes) else {
        panic!("a refused connection shook hands");
    };
    assert_eq!(why, "64 connections are open: try again");
}

#[test]
fn an_app_of_another_protocol_is_named_and_one_that_hangs_up_is_not() {
    use std::io::{BufRead, BufReader};
    let notes: Notes = Arc::new(|_, _| {});
    let (app, client) = UnixStream::pair().unwrap();
    let other = std::thread::Builder::new()
        .name("other-app".into())
        .spawn(move || {
            let mut line = String::new();
            BufReader::new(&app).read_line(&mut line).unwrap();
            let said = "{\"ok\":false,\"text\":\"not a frame: expected value\"}\n";
            (&app).write_all(said.as_bytes()).unwrap();
        })
        .unwrap();
    let Err(why) = Client::over(client, &notes) else {
        panic!("an app of another protocol shook hands");
    };
    assert!(why.contains("another protocol"), "{why}");
    other.join().unwrap();
    // One that accepts and closes, as an app dying in its handshake would.
    let (app, client) = UnixStream::pair().unwrap();
    drop(app);
    let Err(why) = Client::over(client, &notes) else {
        panic!("a closed connection shook hands");
    };
    assert!(!why.contains("another protocol"), "{why}");
}
