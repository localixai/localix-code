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
}

/// The longest system name kept, in `char`s.
pub(crate) const OS_NAME_CHARS: usize = 120;

/// `read` trimmed and cut to [`OS_NAME_CHARS`]; none when nothing is left.
pub(crate) fn kept_os_name(read: &str) -> Option<String> {
    let kept: String = read.trim().chars().take(OS_NAME_CHARS).collect();
    (!kept.is_empty()).then_some(kept)
}
