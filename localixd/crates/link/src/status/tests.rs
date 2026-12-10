use std::time::Duration;

use super::*;

fn at(millis: u64) -> Timestamp {
    Timestamp::from_unix_millis(millis).unwrap()
}

fn down(reason: &str) -> Report {
    Report::Down {
        reason: reason.to_owned(),
        retry_in: Duration::from_secs(1),
    }
}

#[test]
fn starts_off_with_no_url() {
    let status = LinkStatus::new(42, at(0));
    assert_eq!(
        status.text(),
        "{\"pid\":42,\"state\":\"off\",\"since\":\"1970-01-01T00:00:00.000Z\"}\n"
    );
}

/// The status file: up once the link is, down once the relay closes it, up again.
#[test]
fn says_up_down_and_up_again_keeping_the_last_error() {
    let mut status = LinkStatus::new(7, at(0));
    status.linked(Some("wss://relay.example/v1/link"), at(1000));
    status.report(&Report::Up, at(2000));
    assert_eq!(status.state, State::Up);
    status.report(&down("closed (1012)"), at(3000));
    assert_eq!(
        status.text(),
        concat!(
            "{\"pid\":7,\"state\":\"down\",\"since\":\"1970-01-01T00:00:03.000Z\",",
            "\"url\":\"wss://relay.example/v1/link\",",
            "\"lastError\":{\"reason\":\"closed (1012)\",\"at\":\"1970-01-01T00:00:03.000Z\"}}\n"
        )
    );
    // A second down moves the error, not `since`.
    status.report(&down("closed (1006)"), at(4000));
    assert_eq!(status.since, at(3000));
    status.report(&Report::Up, at(5000));
    assert_eq!(status.state, State::Up);
    assert_eq!(status.since, at(5000));
    let last = status.last_error.clone().unwrap();
    assert_eq!((last.reason.as_str(), last.at), ("closed (1006)", at(4000)));
    assert_eq!(LinkStatus::parse(&status.text()), Some(status));
}

#[test]
fn a_refused_stream_changes_nothing() {
    let mut status = LinkStatus::new(1, at(0));
    status.report(&Report::Up, at(10));
    let before = status.clone();
    let refused = Report::Refused {
        id: "spare".to_owned(),
        reason: "the relay answered 403".to_owned(),
    };
    status.report(&refused, at(20));
    assert_eq!(status, before);
}

/// A newer link of the device took the relay: the state says so and survives a read; a
/// throttle changes nothing.
#[test]
fn replaced_is_a_state_of_its_own_and_a_throttle_is_none() {
    let mut status = LinkStatus::new(1, at(0));
    status.report(&Report::Up, at(10));
    let before = status.clone();
    let throttled = Report::Throttled {
        retry_after: Duration::from_secs(5),
    };
    status.report(&throttled, at(15));
    assert_eq!(status, before);
    status.report(&Report::Replaced, at(20));
    assert_eq!(
        (status.state, status.since.clone()),
        (State::Replaced, at(20))
    );
    assert!(
        status.text().contains(r#""state":"replaced""#),
        "{}",
        status.text()
    );
    assert_eq!(LinkStatus::parse(&status.text()), Some(status));
}

#[test]
fn a_new_link_keeps_the_last_error_and_no_link_drops_it() {
    let mut status = LinkStatus::new(1, at(0));
    status.linked(Some("wss://a/link"), at(1));
    status.report(&down("no answer in time"), at(2));
    status.linked(Some("wss://b/link"), at(3));
    assert_eq!(status.state, State::Off);
    assert!(status.last_error.is_some());
    status.linked(None, at(4));
    assert_eq!(status.url, None);
    assert_eq!(status.last_error, None);
}

#[test]
fn escapes_as_json_stringify_does() {
    let mut status = LinkStatus::new(1, at(0));
    status.report(&down("said \"no\"\n\u{1}"), at(0));
    assert!(
        status.text().contains(r#""reason":"said \"no\"\n\u0001""#),
        "{}",
        status.text()
    );
}

#[test]
fn anything_unreadable_is_no_status() {
    for text in [
        "",
        "null",
        "[]",
        "{\"state\":\"up\"}",
        "{\"pid\":1,\"state\":\"sideways\",\"since\":\"1970-01-01T00:00:00.000Z\"}",
        "{\"pid\":1,\"state\":\"up\",\"since\":5}",
    ] {
        assert_eq!(LinkStatus::parse(text), None, "{text}");
    }
    let read = LinkStatus::parse(
        "{\"pid\":3,\"state\":\"up\",\"since\":\"1970-01-01T00:00:00.000Z\",\"url\":1}",
    )
    .unwrap();
    assert_eq!((read.pid, read.state, read.url), (3, State::Up, None));
}
