//! A project's newest commits as a chat offers them to attach: each one's name, the first line
//! of its message, and when it was made, the moment localixd gives in ISO 8601 read into
//! seconds here, pure.

use serde::Serialize;

/// How many commits a snapshot keeps.
pub(super) const KEPT: usize = 20;

/// One commit, newest first in a list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct Commit {
    /// Its whole name.
    pub(crate) sha: String,
    /// The first line of its message.
    pub(crate) subject: String,
    /// When it was made, in seconds since 1970; 0 when the moment did not read.
    pub(crate) when: i64,
}

/// Whether `name` names a commit as Git writes its hash (4 to 64 hex digits): what a page asks
/// for is given to Git only so, never as an option or a range.
pub(crate) fn is_named(name: &str) -> bool {
    (4..=64).contains(&name.len()) && name.bytes().all(|byte| byte.is_ascii_hexdigit())
}

/// The seconds since 1970 of a moment git writes strictly (`2026-12-09T10:30:00+03:00`, or
/// `Z` for UTC); none for anything else.
pub(crate) fn seconds(moment: &str) -> Option<i64> {
    let (date, rest) = moment.split_once('T')?;
    let mut day = date.split('-');
    let (year, month, of) = (day.next()?, day.next()?, day.next()?);
    if day.next().is_some() || year.len() != 4 || month.len() != 2 || of.len() != 2 {
        return None;
    }
    let number = |text: &str| -> Option<i64> {
        (text.bytes().all(|byte| byte.is_ascii_digit()) && !text.is_empty())
            .then(|| text.parse().ok())
            .flatten()
    };
    let (year, month, of) = (number(year)?, number(month)?, number(of)?);
    if !(1..=12).contains(&month) || !(1..=31).contains(&of) {
        return None;
    }
    let (time, offset) = match rest.strip_suffix('Z') {
        Some(time) => (time, 0),
        None => {
            let at = rest.rfind(['+', '-'])?;
            let (time, zone) = rest.split_at(at);
            let sign = if zone.starts_with('-') { -1 } else { 1 };
            let (hours, minutes) = zone.get(1..)?.split_once(':')?;
            (time, sign * (number(hours)? * 3600 + number(minutes)? * 60))
        }
    };
    let mut clock = time.split(':');
    let (hour, minute, second) = (clock.next()?, clock.next()?, clock.next()?);
    if clock.next().is_some() || [hour, minute, second].iter().any(|part| part.len() != 2) {
        return None;
    }
    let (hour, minute, second) = (number(hour)?, number(minute)?, number(second)?);
    if hour > 23 || minute > 59 || second > 60 {
        return None;
    }
    Some(days(year, month, of) * 86_400 + hour * 3600 + minute * 60 + second - offset)
}

/// The days from 1970-01-01 to the given day of the proleptic Gregorian calendar.
fn days(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let of_era = year - era * 400;
    let of_year = (153 * (month + if month > 2 { -3 } else { 9 }) + 2) / 5 + day - 1;
    let of_era_days = of_era * 365 + of_era / 4 - of_era / 100 + of_year;
    era * 146_097 + of_era_days - 719_468
}

#[cfg(test)]
#[path = "log_tests.rs"]
mod tests;
