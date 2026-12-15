//! A pseudo-terminal's two ends, made with rustix's safe calls (P5): the master the daemon reads
//! and writes, non-blocking, and the other end the program is given as its standard streams.
//! Both close on exec, so no other child the daemon starts keeps one open: a copy of the other
//! end held anywhere would keep the terminal's output from ever reading as ended.

use std::io;
use std::os::fd::{AsFd, OwnedFd};

use rustix::fs::{Mode, OFlags};
use rustix::pty::{OpenptFlags, grantpt, openpt, ptsname, unlockpt};
use rustix::termios::{LocalModes, Winsize, tcsetwinsize};

use crate::pty::{Size, Typing};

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

/// Gives the terminal behind `master` a new size, in cells and pixels; the kernel signals its
/// program (SIGWINCH).
///
/// # Errors
/// What the system said (the terminal is gone).
pub(super) fn resize(master: impl AsFd, size: Size) -> io::Result<()> {
    let (width, height) = size.pixels();
    let size = Winsize {
        ws_row: size.rows,
        ws_col: size.cols,
        ws_xpixel: width,
        ws_ypixel: height,
    };
    tcsetwinsize(master, size)?;
    Ok(())
}

/// How the terminal behind `master` takes typing now (its local modes' `ECHO` and `ICANON`, read
/// by `tcgetattr`, a safe call, P5); none when the system does not say (the terminal is gone).
pub(super) fn typing(master: impl AsFd) -> Option<Typing> {
    let modes = rustix::termios::tcgetattr(master).ok()?.local_modes;
    Some(Typing {
        shown: modes.contains(LocalModes::ECHO),
        by_line: modes.contains(LocalModes::ICANON),
    })
}

#[cfg(test)]
mod tests {
    use rustix::termios::{LocalModes, OptionalActions, tcgetattr, tcgetwinsize, tcsetattr};

    use super::{pair, resize, typing};
    use crate::pty::{Size, Typing};

    #[test]
    fn a_cell_size_is_told_as_the_screen_in_pixels() {
        let (master, other) = pair(Size::cells(80, 24)).unwrap();
        let told = tcgetwinsize(&other).unwrap();
        assert_eq!((told.ws_col, told.ws_row, told.ws_xpixel), (80, 24, 0));
        let size = Size {
            cols: 100,
            rows: 30,
            cell_width: 8,
            cell_height: 17,
        };
        resize(&master, size).unwrap();
        let told = tcgetwinsize(&other).unwrap();
        assert_eq!((told.ws_xpixel, told.ws_ypixel), (800, 510));
    }

    #[test]
    fn a_line_read_unseen_is_read_from_the_terminal_settings() {
        let (master, other) = pair(Size::cells(80, 24)).unwrap();
        assert_eq!(
            typing(&master),
            Some(Typing {
                shown: true,
                by_line: true
            })
        );
        let mut modes = tcgetattr(&other).unwrap();
        modes.local_modes.remove(LocalModes::ECHO);
        tcsetattr(&other, OptionalActions::Now, &modes).unwrap();
        assert!(typing(&master).is_some_and(Typing::hidden));
    }
}
