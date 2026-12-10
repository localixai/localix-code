//! The program a call of the app's API comes from: the caller's process, or the nearest one it
//! descends from whose name is known (a coding agent's), and the folder that program works in.
//! The caller is a process on this machine, met over the app's own socket, so it is read here,
//! from the system's process table; which terminal it runs in is localixd's to say
//! (`terminals/ofProcess`, `beside.rs`).

use std::path::PathBuf;

/// How far up a process's parents are followed: past any chain of shells an agent starts.
const DEPTH: usize = 64;

/// The coding agent's program process `pid` is, or descends from (the nearest), and the
/// folder that program works in.
pub fn agent_of(pid: libc::pid_t) -> Option<(String, Option<PathBuf>)> {
    program_among(pid, crate::browser::agent_runs)
}

/// The nearest process, `pid` itself or one it descends from, whose name `known` knows, and
/// the folder it works in (its own, not that of a tool it started elsewhere) where that can be
/// read.
fn program_among(
    pid: libc::pid_t,
    known: impl Fn(&str) -> bool,
) -> Option<(String, Option<PathBuf>)> {
    let mut at = pid;
    for _ in 0..DEPTH {
        if let Some(name) = program(at).filter(|name| known(name)) {
            return Some((name, cwd(at)));
        }
        at = parent(at)?;
    }
    None
}

/// The name process `pid` was started as (a script's, where a runtime runs one).
fn program(pid: libc::pid_t) -> Option<String> {
    crate::terminal::named(&arguments(pid)?)
}

/// Process `pid`'s parent (macOS: its BSD info).
#[cfg(target_os = "macos")]
fn parent(pid: libc::pid_t) -> Option<libc::pid_t> {
    let mut info = std::mem::MaybeUninit::<libc::proc_bsdinfo>::zeroed();
    let size = libc::c_int::try_from(size_of::<libc::proc_bsdinfo>()).ok()?;
    // SAFETY: proc_pidinfo writes at most `size` bytes into `info`, and says how many.
    let wrote = unsafe {
        libc::proc_pidinfo(
            pid,
            libc::PROC_PIDTBSDINFO,
            0,
            info.as_mut_ptr().cast(),
            size,
        )
    };
    if wrote != size {
        return None;
    }
    // SAFETY: proc_pidinfo filled the whole of `info`, as `wrote` says.
    let info = unsafe { info.assume_init() };
    libc::pid_t::try_from(info.pbi_ppid)
        .ok()
        .filter(|parent| *parent > 0)
}

/// Process `pid`'s parent (Linux: the field after its name and state in `/proc`; the name is in
/// brackets and may hold any character, so the fields are read after its last one).
#[cfg(not(target_os = "macos"))]
fn parent(pid: libc::pid_t) -> Option<libc::pid_t> {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    let after = stat.rsplit_once(')')?.1;
    let parent: libc::pid_t = after.split_whitespace().nth(1)?.parse().ok()?;
    (parent > 0).then_some(parent)
}

/// Process `pid`'s arguments (Linux: from `/proc`).
#[cfg(not(target_os = "macos"))]
fn arguments(pid: libc::pid_t) -> Option<Vec<String>> {
    let line = std::fs::read(format!("/proc/{pid}/cmdline")).ok()?;
    let args: Vec<String> = (line.split(|byte| *byte == 0))
        .filter(|arg| !arg.is_empty())
        .map(|arg| String::from_utf8_lossy(arg).into_owned())
        .collect();
    (!args.is_empty()).then_some(args)
}

/// Process `pid`'s arguments (macOS: `KERN_PROCARGS2`, its count, its program's path, then
/// the arguments, each ended by a NUL).
#[cfg(target_os = "macos")]
fn arguments(pid: libc::pid_t) -> Option<Vec<String>> {
    let mut most: libc::c_int = 0;
    let mut size = size_of::<libc::c_int>();
    let mut ask = [libc::CTL_KERN, libc::KERN_ARGMAX];
    let (most_at, size_at, none) = ((&raw mut most).cast(), &raw mut size, std::ptr::null_mut());
    // SAFETY: sysctl writes one c_int into `most`, whose size `size` says.
    let asked = unsafe { libc::sysctl(ask.as_mut_ptr(), 2, most_at, size_at, none, 0) };
    if asked != 0 || most <= 0 {
        return None;
    }
    let mut buffer = vec![0_u8; usize::try_from(most).ok()?];
    let mut size = buffer.len();
    let mut ask = [libc::CTL_KERN, libc::KERN_PROCARGS2, pid];
    let (buffer_at, size_at) = (buffer.as_mut_ptr().cast(), &raw mut size);
    // SAFETY: sysctl writes at most `size` bytes into `buffer`, and says how many in `size`.
    let asked = unsafe { libc::sysctl(ask.as_mut_ptr(), 3, buffer_at, size_at, none, 0) };
    if asked != 0 {
        return None;
    }
    let read = buffer.get(..size)?;
    let count = read.get(..4)?;
    let count = usize::try_from(i32::from_ne_bytes(count.try_into().ok()?)).ok()?;
    // The program's path, its padding, then the arguments: the empty pieces are the padding.
    let args: Vec<String> = (read.get(4..)?.split(|byte| *byte == 0))
        .filter(|piece| !piece.is_empty())
        .skip(1)
        .take(count)
        .map(|arg| String::from_utf8_lossy(arg).into_owned())
        .collect();
    (!args.is_empty()).then_some(args)
}

/// Where process `pid` works (its working directory).
#[cfg(target_os = "macos")]
fn cwd(pid: libc::pid_t) -> Option<PathBuf> {
    use std::os::unix::ffi::OsStrExt;
    let mut info = std::mem::MaybeUninit::<libc::proc_vnodepathinfo>::zeroed();
    let size = libc::c_int::try_from(size_of::<libc::proc_vnodepathinfo>()).ok()?;
    let into = info.as_mut_ptr().cast();
    // SAFETY: proc_pidinfo writes at most `size` bytes into `info`, and says how many.
    let wrote = unsafe { libc::proc_pidinfo(pid, libc::PROC_PIDVNODEPATHINFO, 0, into, size) };
    if wrote != size {
        return None;
    }
    // SAFETY: proc_pidinfo filled the whole of `info`, as `wrote` says.
    let info = unsafe { info.assume_init() };
    // The path is a C string, in rows of 32 (libc's spelling of a MAXPATHLEN array).
    let path = info.pvi_cdir.vip_path;
    let bytes: Vec<u8> = (path.as_flattened().iter())
        .take_while(|byte| **byte != 0)
        .map(|byte| byte.to_ne_bytes()[0])
        .collect();
    (!bytes.is_empty()).then(|| std::ffi::OsStr::from_bytes(&bytes).into())
}

/// Where process `pid` works (its working directory), from `/proc`.
#[cfg(not(target_os = "macos"))]
fn cwd(pid: libc::pid_t) -> Option<PathBuf> {
    std::fs::read_link(format!("/proc/{pid}/cwd")).ok()
}

#[cfg(test)]
#[path = "caller_tests.rs"]
mod tests;
