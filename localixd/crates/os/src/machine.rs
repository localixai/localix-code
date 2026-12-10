//! The port of what this machine is: its kernel, host name, processors, memory, the name its
//! person gave it and the system's own name, each from where this system keeps it. The shell
//! asks the port off its async threads, each ask within a deadline of its own, and makes the
//! machine's facts of what it says (`_ai.localix/machine/info`).

/// The kernel, the host, the processors and the memory, as the system said them; what it did
/// not say is none.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct MachineSaid {
    /// The kernel's release (`uname -r`; Windows' version, `10.0.26100`).
    pub kernel: Option<String>,
    /// The host's name, as the network knows it.
    pub hostname: Option<String>,
    /// Logical processors.
    pub cpus: Option<u64>,
    /// Memory, in bytes.
    pub memory: Option<u64>,
}

/// What this machine is, on this system. Each call blocks (a file, a system call, one of the
/// system's own commands found on its own folders, never the person's `PATH`): an async caller
/// runs it where it may block.
pub trait Machine {
    /// The kernel, the host, the processors and the memory, read now.
    fn system() -> MachineSaid;

    /// The name the machine's person gave it, as the system keeps it, read now (the person may
    /// rename it while the daemon runs); none where the system keeps none or did not say.
    fn own_name() -> Option<String>;

    /// The system's own name and version (`macOS 26.1`, `Ubuntu 24.04.1 LTS`, `Windows 11 Pro
    /// 24H2`), at most 120 characters; none where the system does not say it.
    fn os_name() -> Option<String>;

    /// How far this machine's local time is ahead of UTC now, in minutes (`+120` in Berlin's
    /// summer, `-300` in New York's winter), as the system's own zone says; none where it did
    /// not say. A person is told a moment in their own time with it.
    fn utc_offset_minutes() -> Option<i32>;
}

/// The most a zone is ahead of or behind UTC, in minutes: 14 hours (Kiribati, Baker Island
/// at 12 behind), so a larger answer is not a zone's.
const MOST_OFFSET: i32 = 14 * 60;

/// `+HHMM` or `-HHMM` (`date +%z`), in minutes east of UTC.
#[cfg_attr(
    all(windows, not(test)),
    expect(dead_code, reason = "the Unix side's alone")
)]
pub(crate) fn offset_of(text: &str) -> Option<i32> {
    let text = text.trim();
    let (sign, digits) = match text.as_bytes().first()? {
        b'+' => (1, text.get(1..)?),
        b'-' => (-1, text.get(1..)?),
        _ => return None,
    };
    if digits.len() != 4 || !digits.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    let hours: i32 = digits.get(..2)?.parse().ok()?;
    let minutes: i32 = digits.get(2..)?.parse().ok()?;
    let offset = sign * (hours * 60 + minutes);
    (minutes < 60 && offset.abs() <= MOST_OFFSET).then_some(offset)
}

/// Minutes east of UTC from Windows' bias, minutes west (`UTC = local + bias`).
#[cfg_attr(
    all(unix, not(test)),
    expect(dead_code, reason = "the Windows side's alone")
)]
pub(crate) fn offset_of_bias(bias: i32) -> Option<i32> {
    let offset = bias.checked_neg()?;
    (offset.abs() <= MOST_OFFSET).then_some(offset)
}

/// The longest system name kept, in `char`s.
pub(crate) const OS_NAME_CHARS: usize = 120;

/// `read` trimmed and cut to [`OS_NAME_CHARS`]; none when nothing is left.
pub(crate) fn kept_os_name(read: &str) -> Option<String> {
    let kept: String = read.trim().chars().take(OS_NAME_CHARS).collect();
    (!kept.is_empty()).then_some(kept)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_offset_is_read_as_minutes_east_of_utc_within_fourteen_hours() {
        assert_eq!(offset_of("+0200\n"), Some(120));
        assert_eq!(offset_of("-0330"), Some(-210));
        assert_eq!(offset_of("+0000"), Some(0));
        assert_eq!(offset_of("+1400"), Some(840));
        for wrong in [
            "", "+", "0200", "+02:00", "+0260", "+1500", "-99999", "+02a0",
        ] {
            assert_eq!(offset_of(wrong), None, "{wrong:?}");
        }
        assert_eq!(offset_of_bias(-60), Some(60));
        assert_eq!(offset_of_bias(300), Some(-300));
        assert_eq!(offset_of_bias(i32::MIN), None);
    }
}
