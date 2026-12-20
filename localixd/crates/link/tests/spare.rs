//! The spare stream as scripts: the spare is dialled once the link is up, a client's
//! first frame takes it and another is dialled; it goes with the link; one dropped unused or
//! refused is not dialled again before the next up; none without `spare`.

#![allow(
    clippy::unwrap_used,
    clippy::wildcard_enum_match_arm,
    reason = "test code: a broken script is the test's failure"
)]

#[path = "support/run.rs"]
mod support;

use localixd_contracts::relay::STREAMS_PER_DEVICE;
use localixd_link::{Control, Effect, Input, Report, StreamEvent, Target};
use support::{Run, failed, nothing, settings, stream_url};

/// The dials of streams in `out`, as (url, target).
fn stream_dials(out: &[Effect]) -> Vec<(String, Target)> {
    out.iter()
        .filter_map(|effect| match effect {
            Effect::DialStream { url, target, .. } => Some((url.clone(), target.clone())),
            _ => None,
        })
        .collect()
}

fn spare_dial() -> Vec<(String, Target)> {
    vec![(stream_url("spare"), Target::Spare)]
}

fn up() -> Run {
    let (mut run, _) = Run::start(settings());
    let out = run.control(1, Control::Opened);
    assert_eq!(
        out[0],
        Effect::Report(Report::Up),
        "up is said before the spare"
    );
    assert_eq!(stream_dials(&out), spare_dial());
    run
}

#[test]
fn a_clients_first_frame_takes_it_and_another_is_dialled() {
    let mut run = up();
    nothing(run.stream(1, StreamEvent::Opened));
    let out = run.stream(1, StreamEvent::FirstFrame);
    assert_eq!(
        out[0],
        Effect::Adopt {
            key: run.key(1),
            target: Target::Spare
        }
    );
    assert_eq!(stream_dials(&out), spare_dial());
    // The taken spare is a client's stream: later frames are nothing to the link.
    nothing(run.stream(1, StreamEvent::FirstFrame));
}

#[test]
fn goes_with_the_link_closed_when_it_drops_and_dialled_again_when_up() {
    let mut run = up();
    run.stream(1, StreamEvent::Opened);
    let out = run.control(1, Control::Ended("the socket ended".to_owned()));
    assert_eq!(
        out[0],
        Effect::CloseStream(run.key(1)),
        "closed before down is said"
    );
    assert!(matches!(out[1], Effect::Report(Report::Down { .. })));
    run.next();
    assert_eq!(stream_dials(&run.control(2, Control::Opened)), spare_dial());
}

#[test]
fn one_dropped_unused_is_not_dialled_again_before_the_link_is_up_again() {
    let mut run = up();
    run.stream(1, StreamEvent::Opened);
    nothing(run.stream(1, StreamEvent::Ended));
    nothing(run.until(59_999));
    run.control(1, Control::Closed(1000));
    run.next();
    assert_eq!(stream_dials(&run.control(2, Control::Opened)), spare_dial());
}

#[test]
fn a_refused_spare_is_said_and_asked_again_only_when_up_again() {
    let mut run = up();
    let out = run.stream(
        1,
        StreamEvent::Failed(localixd_link::DialFailure::Status(403)),
    );
    assert_eq!(
        out,
        [Effect::Report(Report::Refused {
            id: "spare".to_owned(),
            reason: "the relay answered 403".to_owned()
        })]
    );
    assert!(run.link.is_up());
    nothing(run.until(59_000));
    run.control(1, Control::Closed(1000));
    run.next();
    assert_eq!(stream_dials(&run.control(2, Control::Opened)), spare_dial());
}

#[test]
fn none_is_dialled_without_spare() {
    let mut settings = settings();
    settings.spare = false;
    let (mut run, _) = Run::start(settings);
    assert_eq!(
        stream_dials(&run.control(1, Control::Opened)),
        Vec::<(String, Target)>::new()
    );
    run.control(1, Control::Closed(1000));
    run.next();
    assert_eq!(
        stream_dials(&run.control(2, Control::Opened)),
        Vec::<(String, Target)>::new()
    );
}

#[test]
fn reconnect_during_in_flight_spare_dial_closes_stale_and_dials_fresh_spare() {
    let mut run = up();
    let dropped = run.control(1, Control::Closed(1000));
    assert_eq!(
        dropped[0],
        Effect::CloseStream(run.key(1)),
        "in-flight spare dial is closed on drop"
    );
    // Late opened event from the cancelled dial is ignored.
    nothing(run.stream(1, StreamEvent::Opened));
    run.next();
    let reconnected = run.control(2, Control::Opened);
    assert_eq!(stream_dials(&reconnected), spare_dial());
    nothing(run.stream(2, StreamEvent::Opened));
    let out = run.stream(2, StreamEvent::FirstFrame);
    assert!(matches!(
        out[0],
        Effect::Adopt {
            key,
            target: Target::Spare,
        } if key == run.key(2)
    ));
}

#[test]
fn open_stream_enforces_max_streams_cap() {
    let mut s = settings();
    s.spare = false;
    let (mut run, _) = Run::start(s);
    run.control(1, Control::Opened);
    for idx in 0..STREAMS_PER_DEVICE {
        let out = run.control(1, Control::Text(format!(r#"{{"open":"stream-{idx:04}"}}"#)));
        assert_eq!(stream_dials(&out).len(), 1);
    }
    let refused = run.control(1, Control::Text(r#"{"open":"stream-over"}"#.to_owned()));
    assert_eq!(
        refused,
        [Effect::Report(Report::Refused {
            id: "stream-over".to_owned(),
            reason: "too many open streams".to_owned(),
        })]
    );
}

#[test]
fn fill_spare_respects_max_streams_and_resumes_when_a_slot_frees() {
    let mut run = up();
    nothing(run.stream(1, StreamEvent::Opened));
    // Fill the remaining slots with opened client streams, the spare the first.
    for idx in 0..STREAMS_PER_DEVICE - 1 {
        let out = run.control(1, Control::Text(format!(r#"{{"open":"stream-{idx:04}"}}"#)));
        assert_eq!(stream_dials(&out).len(), 1);
        let key = idx + 2;
        let adopted = run.stream(key, StreamEvent::Opened);
        assert!(matches!(adopted.as_slice(), [Effect::Adopt { .. }]));
    }
    // Adopting the ready spare at the cap must dial no stream past it.
    let adopted = run.stream(1, StreamEvent::FirstFrame);
    assert_eq!(
        adopted,
        [Effect::Adopt {
            key: run.key(1),
            target: Target::Spare,
        }]
    );
    assert_eq!(stream_dials(&adopted), []);
    // Ending an adopted stream frees a slot and replenishes the spare.
    let freed = run.stream(2, StreamEvent::Ended);
    assert_eq!(stream_dials(&freed), spare_dial());
}

#[test]
fn stop_closes_the_ready_spare_and_a_spare_dial_still_out() {
    let mut run = up();
    run.stream(1, StreamEvent::Opened);
    let out = run.on(Input::Stop);
    assert_eq!(
        out,
        [
            Effect::CloseStream(run.key(1)),
            Effect::DropControl(run.dial(1))
        ]
    );
    let mut run = up();
    let out = run.on(Input::Stop);
    assert_eq!(
        out,
        [
            Effect::CloseStream(run.key(1)),
            Effect::DropControl(run.dial(1))
        ]
    );
    nothing(run.stream(1, StreamEvent::Opened));
    let _ = failed(0);
}
