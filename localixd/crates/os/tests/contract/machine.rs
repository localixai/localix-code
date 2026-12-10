//! [`Machine`]: every system says its kernel, its host's name, its processors, its memory and
//! its own name; the name its person gave it is optional (a Linux box may keep none).

use localixd_os::{Machine as _, Native};

#[test]
fn the_system_says_what_the_machine_is() {
    let said = Native::system();
    let kernel = said.kernel.unwrap_or_default();
    assert!(kernel.chars().any(|c| c.is_ascii_digit()), "{kernel:?}");
    assert_ne!(said.hostname.unwrap_or_default().trim(), "");
    assert!(said.cpus.is_some_and(|cpus| cpus > 0));
    assert!(said.memory.is_some_and(|memory| memory > 64 * 1024 * 1024));
    let named = Native::os_name().unwrap_or_default();
    assert!(
        !named.is_empty() && named.chars().count() <= 120,
        "{named:?}"
    );
}

#[test]
fn a_name_the_person_gave_is_one_line_of_text_when_there_is_one() {
    if let Some(own) = Native::own_name() {
        assert_ne!(own.trim(), "");
        assert!(!own.trim().contains('\n'), "{own:?}");
    }
}

#[test]
fn the_zones_offset_is_said_within_fourteen_hours_of_utc() {
    let offset = Native::utc_offset_minutes();
    assert!(
        offset.is_some_and(|offset| offset.abs() <= 14 * 60),
        "{offset:?}"
    );
}
