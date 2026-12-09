//! Tests of `log`: a commit named only by its hash, and the moments git writes read into the
//! seconds a chat shows, against the system's own reading of them.

use super::{is_named, seconds};

#[test]
fn a_commit_is_named_by_its_hash_alone() {
    assert!(is_named("1234abcd"));
    assert!(is_named(&"a".repeat(64)));
    assert!(!is_named("abc"));
    assert!(!is_named(&"a".repeat(65)));
    assert!(!is_named("--all"));
    assert!(!is_named("HEAD~1"));
    assert!(!is_named("main..dev"));
}

#[test]
fn a_moment_reads_as_seconds_since_1970_in_any_zone() {
    assert_eq!(seconds("1970-01-01T00:00:00Z"), Some(0));
    assert_eq!(seconds("1970-01-01T00:00:00+00:00"), Some(0));
    assert_eq!(seconds("2025-11-30T00:00:00+00:00"), Some(1_764_460_800));
    assert_eq!(seconds("2025-11-30T03:00:00+03:00"), Some(1_764_460_800));
    assert_eq!(seconds("2025-11-29T19:30:00-04:30"), Some(1_764_460_800));
    assert_eq!(seconds("2000-02-29T12:00:00Z"), Some(951_825_600));
    assert_eq!(seconds("1969-12-31T23:59:59Z"), Some(-1));
}

#[test]
fn what_is_no_strict_moment_reads_as_none() {
    for said in [
        "",
        "2025-11-30",
        "2025-11-30 00:00:00+00:00",
        "2025-13-01T00:00:00Z",
        "2025-11-30T24:00:00Z",
        "2025-11-30T00:00Z",
        "2025-11-30T00:00:00",
        "2025-11-30T00:00:00+0300",
        "25-11-30T00:00:00Z",
        "2025-11-30T00:00:00+aa:00",
    ] {
        assert_eq!(seconds(said), None, "{said}");
    }
}

#[test]
fn every_day_of_four_centuries_follows_the_one_before() {
    let mut last = seconds("1900-01-01T00:00:00Z").unwrap();
    for year in 1900..2300 {
        for month in 1..=12 {
            let length = match month {
                2 if (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 => 29,
                2 => 28,
                4 | 6 | 9 | 11 => 30,
                _ => 31,
            };
            for day in 1..=length {
                if (year, month, day) == (1900, 1, 1) {
                    continue;
                }
                let now = seconds(&format!("{year:04}-{month:02}-{day:02}T00:00:00Z")).unwrap();
                assert_eq!(now - last, 86_400, "{year}-{month}-{day}");
                last = now;
            }
        }
    }
}
