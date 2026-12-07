//! A pseudo-terminal's two ends, made with rustix's safe calls (P5): the master the daemon reads
//! and writes, non-blocking, and the other end the program is given as its standard streams.
//! Both close on exec, so no other child the daemon starts keeps one open: a copy of the other
//! end held anywhere would keep the terminal's output from ever reading as ended.

use std::io;
use std::os::fd::{AsFd, OwnedFd};

use rustix::fs::{Mode, OFlags};
use rustix::pty::{OpenptFlags, grantpt, openpt, ptsname, unlockpt};
use rustix::termios::{Winsize, tcsetwinsize};

use crate::pty::Size;

/// A terminal of `size`: its master end (non-blocking) and its other end.
///
/// # Errors
/// What the system said when one of the calls failed (no pseudo-terminal left).
pub(super) fn pair(size: Size) -> io::Result<(OwnedFd, OwnedFd)> {
    let master = openpt(open_flags())?;
    // Where `openpt` cannot say it at once, at once after (`posix_openpt` takes no O_CLOEXEC).
    #[cfg(not(any(target_os = "linux", target_os = "android")))]
    rustix::io::fcntl_setfd(&master, rustix::io::FdFlags::CLOEXEC)?;
    grantpt(&master)?;
    unlockpt(&master)?;
    let name = ptsname(&master, Vec::new())?;
    let flags = OFlags::RDWR | OFlags::NOCTTY | OFlags::CLOEXEC;
    let other = rustix::fs::open(name.as_c_str(), flags, Mode::empty())?;
    resize(&master, size)?;
    rustix::io::ioctl_fionbio(&master, true)?;
    Ok((master, other))
}

/// How the master end is opened: read and write, never the daemon's own controlling terminal,
/// closed on exec where the system lets `openpt` say it.
fn open_flags() -> OpenptFlags {
    let flags = OpenptFlags::RDWR | OpenptFlags::NOCTTY;
    #[cfg(any(target_os = "linux", target_os = "android"))]
    let flags = flags | OpenptFlags::CLOEXEC;
    flags
}

/// Gives the terminal behind `master` a new size; the kernel signals its program (SIGWINCH).
///
/// # Errors
/// What the system said (the terminal is gone).
pub(super) fn resize(master: impl AsFd, size: Size) -> io::Result<()> {
    let size = Winsize {
        ws_row: size.rows,
        ws_col: size.cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    };
    tcsetwinsize(master, size)?;
    Ok(())
}
