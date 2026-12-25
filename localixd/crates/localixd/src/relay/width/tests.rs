//! The window over a link of a rate and a length, one queue down, on a drawn clock: a film's slices
//! asked without a pause.

use std::collections::VecDeque;
use std::time::Duration;

use proptest::prelude::*;

use super::{Change, FIRST, LATE, MOST, Width};

const RECORD: u64 = 65_519;

/// What a run over the link came to.
struct Run {
    /// The part of the link's bytes that were used after the start, in hundredths.
    used: u64,
    widest: u64,
    width: Width,
    now: u64,
}

/// `seconds` of answers as fast as the window lets them, over `mbit` Mbit/s and a round trip of
/// `trip` ms; times in microseconds.
fn film(mbit: u64, trip: u64, seconds: u64) -> Run {
    let (half, end) = (trip * 500, seconds * 1_000_000);
    let at = |micros: u64| Duration::from_micros(micros);
    let mut width = Width::new();
    let (ask, first) = width.said(at(0));
    assert!(ask && first.is_none());
    width.ponged(at(trip * 1000));
    let (mut window, mut widest) = (FIRST, FIRST);
    // What the other machine may send, and when more of it is known there.
    let (mut credit, mut coming) = (FIRST, VecDeque::<(u64, u64)>::new());
    let (mut free, mut taken, mut owed, mut used) = (trip * 1000, 0, 0, 0);
    loop {
        while let Some(&(when, bytes)) = coming.front() {
            if when > free && credit > 0 {
                break;
            }
            free = free.max(when);
            credit += bytes;
            coming.pop_front();
        }
        let bytes = credit.min(RECORD);
        credit -= bytes;
        free += bytes * 8 / mbit;
        let now = free + half;
        if now >= end {
            break;
        }
        if now >= 3_000_000 {
            used += bytes;
        }
        taken += bytes;
        match width.came(usize::try_from(bytes).unwrap(), at(now)) {
            Some(Change::Wider(more)) => {
                window += u64::from(more);
                coming.push_back((now + half, u64::from(more)));
            }
            Some(Change::Narrower(less)) => {
                window -= u64::from(less);
                owed += u64::from(less);
            }
            None => {}
        }
        widest = widest.max(window);
        let kept = owed.min(taken);
        owed -= kept;
        taken -= kept;
        if taken >= LATE {
            coming.push_back((now + half, taken));
            taken = 0;
        }
    }
    let carries = (end - 3_000_000) * mbit / 8;
    Run {
        used: used * 100 / carries,
        widest,
        width,
        now: end,
    }
}

#[test]
fn a_long_link_is_filled_and_a_slow_one_keeps_its_short_queue() {
    let long = film(20, 150, 12);
    assert!(long.used >= 85, "{} %", long.used);
    let slow = film(5, 60, 12);
    assert!(slow.used >= 90, "{} %", slow.used);
    assert_eq!(slow.widest, FIRST);
}

#[test]
fn what_was_let_ahead_is_taken_back_once_the_film_is_over() {
    let mut run = film(20, 150, 6);
    assert!(run.widest > FIRST);
    let later = Duration::from_micros(run.now) + Duration::from_secs(2);
    let (ask, change) = run.width.said(later);
    assert!(ask);
    let Some(Change::Narrower(_)) = change else {
        panic!("{change:?}");
    };
    assert_eq!(run.width.window, FIRST);
    // A line said while the answer is on its way asks no second time.
    assert_eq!(run.width.said(later), (false, None));
}

proptest! {
    #[test]
    fn any_link_is_let_ahead_between_the_first_window_and_the_most(
        mbit in 2_u64..200, trip in 5_u64..300,
    ) {
        let run = film(mbit, trip, 14);
        prop_assert!(run.widest >= FIRST && run.widest <= MOST);
        // What fits into the first window with its slack is never given more.
        let holds = mbit * 125 * (trip + (trip / 3).max(60));
        if holds + LATE <= FIRST * 9 / 10 {
            prop_assert_eq!(run.widest, FIRST);
        }
        if holds + LATE <= MOST {
            prop_assert!(run.used >= 80, "{} %", run.used);
        }
    }
}
