//! ISO 8601 moments for session list ordering: any valid RFC 3339 date-time (whole seconds,
//! milliseconds, nanoseconds, or a `±HH:MM` offset) is parsed to UTC milliseconds and written in
//! the daemon's single millisecond UTC form, so sessions from harnesses that format timestamps
//! differently sort strictly by time (P1: pure, sans I/O).

use localixd_contracts::time::Timestamp;

/// Milliseconds after the Unix epoch of an ISO 8601 date-time (`YYYY-MM-DDTHH:MM:SS`, optional
/// `.fraction`, and `Z`, `z`, or `±HH:MM`); `None` for any other text or a moment before 1970.
#[must_use]
pub(crate) fn unix_millis(raw: &str) -> Option<u64> {
    let bytes = raw.as_bytes();
    let (date, rest) = bytes.split_at_checked(10)?;
    let (year, month, day) = parse_date(date)?;
    let [b'T' | b't', h0, h1, b':', m0, m1, b':', s0, s1, tail @ ..] = rest else {
        return None;
    };
    let (hour, minute, second) = (
        digits(&[*h0, *h1])?,
        digits(&[*m0, *m1])?,
        digits(&[*s0, *s1])?,
    );
    if hour >= 24 || minute >= 60 || second >= 60 {
        return None;
    }
    let (milli, tz) = parse_fraction(tail)?;
    let offset_ms = parse_offset(tz)?;
    let days = days_from_civil(year, month, day)?;
    let local_ms = days
        .checked_mul(86_400_000)?
        .checked_add(((hour * 60 + minute) * 60 + second).checked_mul(1000)?)?
        .checked_add(milli)?;
    let utc = i128::from(local_ms).checked_sub(i128::from(offset_ms))?;
    u64::try_from(utc).ok()
}

/// Whether `raw` is a valid ISO 8601 date-time with a UTC or numeric offset.
#[must_use]
pub fn valid_timestamp(raw: &str) -> bool {
    unix_millis(raw).is_some()
}

/// `raw` written in canonical UTC milliseconds (`YYYY-MM-DDTHH:MM:SS.sssZ`) when it parses as a
/// real moment; otherwise kept as given.
#[must_use]
pub(crate) fn normalize(raw: &str) -> String {
    unix_millis(raw)
        .and_then(Timestamp::from_unix_millis)
        .map_or_else(|| raw.to_owned(), String::from)
}

fn parse_date(date: &[u8]) -> Option<(u64, u64, u64)> {
    let [y0, y1, y2, y3, b'-', m0, m1, b'-', d0, d1] = date else {
        return None;
    };
    let (year, month, day) = (
        digits(&[*y0, *y1, *y2, *y3])?,
        digits(&[*m0, *m1])?,
        digits(&[*d0, *d1])?,
    );
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let max_day = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return None,
    };
    (1..=max_day).contains(&day).then_some((year, month, day))
}

fn parse_fraction(tail: &[u8]) -> Option<(u64, &[u8])> {
    let Some(rest) = tail.strip_prefix(b".") else {
        return Some((0, tail));
    };
    let count = rest.iter().take_while(|byte| byte.is_ascii_digit()).count();
    if count == 0 {
        return None;
    }
    let (frac, tz) = rest.split_at_checked(count)?;
    let milli = frac
        .iter()
        .chain(b"000")
        .take(3)
        .fold(0_u64, |sum, byte| sum * 10 + u64::from(byte - b'0'));
    Some((milli, tz))
}

fn parse_offset(tz: &[u8]) -> Option<i64> {
    match tz {
        [b'Z' | b'z'] => Some(0),
        [sign @ (b'+' | b'-'), h0, h1, b':', m0, m1] => {
            let (hour, minute) = (digits(&[*h0, *h1])?, digits(&[*m0, *m1])?);
            if hour >= 24 || minute >= 60 {
                return None;
            }
            let total = i64::try_from((hour * 60 + minute) * 60_000).ok()?;
            Some(if *sign == b'+' { total } else { -total })
        }
        _ => None,
    }
}

fn digits(bytes: &[u8]) -> Option<u64> {
    bytes.iter().try_fold(0_u64, |sum, byte| {
        byte.is_ascii_digit()
            .then(|| sum * 10 + u64::from(byte - b'0'))
    })
}

fn days_from_civil(year: u64, month: u64, day: u64) -> Option<u64> {
    let year = if month <= 2 {
        year.checked_sub(1)?
    } else {
        year
    };
    let era = year / 400;
    let year_of_era = year % 400;
    let shifted_month = if month > 2 { month - 3 } else { month + 9 };
    let day_of_year = (153 * shifted_month + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    (era * 146_097 + day_of_era).checked_sub(719_468)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "test code")]
mod tests {
    use super::*;

    #[test]
    fn normalizes_whole_seconds_nanoseconds_and_offsets_to_utc_millis() {
        assert_eq!(
            normalize("2026-12-18T09:05:20Z"),
            "2026-12-18T09:05:20.000Z"
        );
        assert_eq!(
            normalize("2026-12-18T09:05:20.5Z"),
            "2026-12-18T09:05:20.500Z"
        );
        assert_eq!(
            normalize("2026-12-06T18:58:01.944246941Z"),
            "2026-12-06T18:58:01.944Z"
        );
        assert_eq!(
            normalize("2026-12-18T11:05:20+02:00"),
            "2026-12-18T09:05:20.000Z"
        );
        assert_eq!(
            normalize("2026-12-18T04:05:20.123-05:00"),
            "2026-12-18T09:05:20.123Z"
        );
    }

    #[test]
    fn rejects_invalid_timestamps() {
        for bad in [
            "",
            "2026-12-18T09:05:20",
            "2026-12-18T09:05:20.Z",
            "2026-02-29T00:00:00Z",
            "2026-12-18T24:00:00Z",
            "2026-12-18T09:05:20+24:00",
            "1969-12-31T23:59:59Z",
        ] {
            assert_eq!(unix_millis(bad), None, "{bad}");
            assert!(!valid_timestamp(bad), "{bad}");
        }
        assert!(valid_timestamp("2024-02-29T23:59:59.999Z"));
    }
}
