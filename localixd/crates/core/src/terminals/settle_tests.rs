//! Tests of `settle`: a settled wait weighed only as its terminal changes and at its own due
//! moments ends as, and when, the app's loop that looks every millisecond does (V1, seeded); and
//! the cases a person reads in the docs, each at its moment.

use proptest::prelude::*;

use super::{ASKED, CommandEnd, Pace, QUIET, SETTLE, Seen, Settle, TAKEN, Until};
use crate::io::Typing;
use localixd_contracts::time::Now;

/// What happens to a terminal at a moment.
#[derive(Debug, Clone, Copy)]
enum Event {
    /// Its program wrote; `shows` its text one more time.
    Output {
        shows: bool,
    },
    Started,
    Ended(Option<i32>),
    Typing(Option<Typing>),
    Exited,
}

/// A terminal as a wait reads it.
#[derive(Debug, Default)]
struct Term {
    pace: Pace,
    running: Option<Now>,
    exited: bool,
    count: usize,
}

impl Term {
    fn apply(&mut self, now: Now, event: Event) {
        match event {
            Event::Output { shows } => {
                self.pace.output(now);
                self.count += usize::from(shows);
            }
            Event::Started => {
                self.running.get_or_insert(now);
            }
            Event::Ended(code) => {
                if let Some(since) = self.running.take() {
                    self.pace.command_ended(since, now, code);
                }
            }
            Event::Typing(typing) => self.pace.typing = typing,
            Event::Exited => self.exited = true,
        }
    }

    fn seen(&self, now: Now) -> Seen<'_> {
        Seen {
            now,
            count: self.count,
            exited: self.exited,
            running: self.running,
            pace: &self.pace,
        }
    }
}

const fn ms(at: u64) -> Now {
    Now::from_millis(at)
}

fn settle(needle: Option<&str>, before: usize, most: u64) -> Settle {
    Settle {
        needle: needle.map(str::to_owned),
        before,
        start: ms(0),
        first: 0,
        ended: 0,
        deadline: ms(most),
    }
}

/// The wait driven as the core drives it: weighed at its start, after each moment something
/// happened, and at each due moment it named; when and how it ended.
fn driven(wait: &Settle, events: &[(u64, Event)]) -> (u64, Until) {
    let mut term = Term::default();
    let mut due = None;
    for at in 0..=wait.deadline.as_millis() {
        let mut happened = false;
        for (_, event) in events.iter().filter(|(when, _)| *when == at) {
            term.apply(ms(at), *event);
            happened = true;
        }
        if at == 0 || happened || due == Some(at) {
            match wait.weigh(term.seen(ms(at))) {
                Ok(until) => return (at, until),
                Err(next) => {
                    assert!(next.as_millis() > at, "a due moment after now");
                    due = Some(next.as_millis());
                }
            }
        }
    }
    panic!("the wait outlived its deadline");
}

/// The app's loop, a millisecond a turn, as it reads: the model.
fn looked(wait: &Settle, events: &[(u64, Event)]) -> (u64, Until) {
    let mut term = Term::default();
    let ms_of = |duration: std::time::Duration| u64::try_from(duration.as_millis()).unwrap();
    for at in 0..=wait.deadline.as_millis() {
        for (_, event) in events.iter().filter(|(when, _)| *when == at) {
            term.apply(ms(at), *event);
        }
        let pace = &term.pace;
        if wait.needle.is_some() && term.count > wait.before {
            return (at, Until::Matched);
        }
        if term.exited {
            return (at, Until::Exited);
        }
        if let Some(last) = pace.last
            && pace.ended > wait.ended
            && term.running.is_none()
            && at - last.at.as_millis() >= ms_of(TAKEN)
        {
            return (at, Until::Finished(last));
        }
        let idle = at - pace.changed_at.as_millis();
        let moved = pace.version != wait.first;
        let running = term.running.is_some();
        let typing = if idle >= ms_of(SETTLE) && at >= ms_of(SETTLE) {
            pace.typing
        } else {
            None
        };
        if typing.is_some_and(|typing| !typing.shown && typing.by_line) {
            return (at, Until::Asking);
        }
        if pace.ended > wait.ended {
        } else if wait.needle.is_none() && running {
            let quiet = typing.map(|typing| ms_of(if typing.by_line { ASKED } else { SETTLE }));
            if quiet.is_some_and(|quiet| idle >= quiet && at >= quiet) {
                return (at, Until::Settled);
            }
        } else if wait.needle.is_none() {
            if moved && idle >= ms_of(SETTLE) {
                return (at, Until::Settled);
            }
            if at >= ms_of(QUIET) {
                return (
                    at,
                    if moved {
                        Until::Deadline
                    } else {
                        Until::Settled
                    },
                );
            }
        }
        if at >= wait.deadline.as_millis() {
            let until = if wait.needle.is_none() && running {
                Until::Running
            } else {
                Until::Deadline
            };
            return (at, until);
        }
    }
    panic!("the model outlived its deadline");
}

fn event() -> impl Strategy<Value = Event> {
    let typing = proptest::option::of(
        (any::<bool>(), any::<bool>()).prop_map(|(shown, by_line)| Typing { shown, by_line }),
    );
    prop_oneof![
        6 => any::<bool>().prop_map(|shows| Event::Output { shows }),
        2 => Just(Event::Started),
        2 => proptest::option::of(-2i32..3).prop_map(Event::Ended),
        2 => typing.prop_map(Event::Typing),
        1 => Just(Event::Exited),
    ]
}

proptest! {
    #![proptest_config(ProptestConfig {
        rng_seed: proptest::test_runner::RngSeed::Fixed(33),
        cases: 256,
        ..ProptestConfig::default()
    })]

    #[test]
    fn a_wait_weighed_at_its_moments_ends_as_one_that_looks_each_millisecond(
        events in proptest::collection::vec((0u64..5000, event()), 0..24),
        needle in any::<bool>(),
        before in 0usize..3,
        most in 1u64..6000,
    ) {
        let wait = settle(needle.then_some("x"), before, most);
        prop_assert_eq!(driven(&wait, &events), looked(&wait, &events));
    }
}

#[test]
fn a_program_that_prints_nothing_is_quiet() {
    let wait = settle(None, 0, 10_000);
    assert_eq!(driven(&wait, &[]), (1500, Until::Settled));
}

#[test]
fn output_that_stops_has_settled_after_a_while() {
    let wait = settle(None, 0, 10_000);
    let out = Event::Output { shows: false };
    assert_eq!(
        driven(&wait, &[(10, out), (300, out)]),
        (700, Until::Settled)
    );
    // Still coming after the quiet a wait gives it: not done.
    let streaming: Vec<_> = (0..40).map(|at| (at * 100, out)).collect();
    assert_eq!(driven(&wait, &streaming), (1500, Until::Deadline));
}

#[test]
fn a_command_that_ends_is_finished_once_the_shell_runs_nothing_more() {
    let wait = settle(None, 0, 10_000);
    let events = [(5, Event::Started), (900, Event::Ended(Some(2)))];
    let end = CommandEnd {
        code: Some(2),
        took_ms: 895,
        at: ms(900),
    };
    assert_eq!(driven(&wait, &events), (940, Until::Finished(end)));
}

#[test]
fn a_line_read_unseen_is_asking() {
    let wait = settle(None, 0, 10_000);
    let hidden = Event::Typing(Some(Typing {
        shown: false,
        by_line: true,
    }));
    let events = [
        (0, Event::Started),
        (50, Event::Output { shows: false }),
        (60, hidden),
    ];
    assert_eq!(driven(&wait, &events), (450, Until::Asking));
}

#[test]
fn a_command_at_work_is_waited_for_by_how_it_reads() {
    let wait = settle(None, 0, 10_000);
    let lines = Event::Typing(Some(Typing {
        shown: true,
        by_line: true,
    }));
    let keys = Event::Typing(Some(Typing {
        shown: false,
        by_line: false,
    }));
    assert_eq!(
        driven(&wait, &[(0, Event::Started), (0, lines)]),
        (3000, Until::Settled)
    );
    assert_eq!(
        driven(&wait, &[(0, Event::Started), (0, keys)]),
        (400, Until::Settled)
    );
    // Not told how it reads: it runs until the time does.
    assert_eq!(
        driven(&wait, &[(0, Event::Started)]),
        (10_000, Until::Running)
    );
}

#[test]
fn a_text_waited_for_must_show_once_more() {
    let wait = settle(Some("x"), 1, 2000);
    let shows = Event::Output { shows: true };
    assert_eq!(driven(&wait, &[(10, shows)]), (2000, Until::Deadline));
    assert_eq!(
        driven(&wait, &[(10, shows), (20, shows)]),
        (20, Until::Matched)
    );
}

#[test]
fn what_was_typed_counts_the_text_it_echoes() {
    let mut pace = Pace::default();
    assert_eq!(pace.count_before_typed("ok", 1), None, "nothing typed");
    // No settled wait asked yet: the screen is not read, and stands for itself until output.
    let never = || -> String { panic!("the screen read for a terminal no one waits on") };
    pace.typed(b"echo ok\r", never);
    assert_eq!(pace.count_before_typed("ok", 1), Some(2));
    pace.output(Now::from_millis(1));
    assert_eq!(
        pace.count_before_typed("ok", 2),
        None,
        "changed since, not kept"
    );
    // Asked once: what it showed is kept.
    pace.asked = true;
    pace.typed(b"echo ok\r", || "ok\n$ ".to_owned());
    pace.output(Now::from_millis(2));
    assert_eq!(pace.count_before_typed("ok", 5), Some(2));
    assert_eq!(pace.count_before_typed("", 5), Some(0));
}
