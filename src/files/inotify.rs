//! Linux: inotify on each folder listened to, read by a thread that sleeps in the kernel until
//! one of them changes. A watch is added as a folder is opened and removed as it is shut; a
//! watch of the whole subtree adds one to every folder under the root, and to each new one as
//! it comes, and tells every path by its name.

use std::collections::{BTreeMap, BTreeSet};
use std::ffi::CString;
use std::io;
use std::os::fd::{AsRawFd as _, FromRawFd as _, OwnedFd};
use std::os::unix::ffi::OsStrExt as _;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use super::{Change, Tell};

/// What is heard of a folder: an entry made, removed, renamed or written, and the folder
/// itself gone. Nothing of a file only read: a search through the folder would drown the rest.
const HEARD: u32 = libc::IN_CREATE
    | libc::IN_MODIFY
    | libc::IN_CLOSE_WRITE
    | libc::IN_DELETE
    | libc::IN_MOVED_FROM
    | libc::IN_MOVED_TO
    | libc::IN_DELETE_SELF
    | libc::IN_MOVE_SELF
    | libc::IN_ONLYDIR;

/// The most folders a whole subtree's watch adds: the kernel's own limit is near.
const MOST_FOLDERS: usize = 8192;

/// What the reader and `listen` share: the inotify descriptor, the folder each watch is of,
/// whether every path under the root is told, and who is told.
struct Shared {
    notify: OwnedFd,
    watched: Mutex<BTreeMap<i32, PathBuf>>,
    whole: bool,
    tell: Tell,
}

/// The watches, and the pipe that ends the reader. The reader is never waited for: it holds
/// what it reads, and ends by itself once woken.
pub(super) struct Stream {
    shared: Arc<Shared>,
    stop: OwnedFd,
}

impl Stream {
    pub(super) fn new(root: &Path, tell: Tell, whole: bool) -> io::Result<Self> {
        // SAFETY: a plain system call; the descriptor it returns is owned from here.
        let notify = unsafe { libc::inotify_init1(libc::IN_CLOEXEC | libc::IN_NONBLOCK) };
        if notify < 0 {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: just returned by the kernel, and owned by nothing else.
        let notify = unsafe { OwnedFd::from_raw_fd(notify) };
        let mut ends = [0; 2];
        // SAFETY: `ends` has room for the two descriptors the call writes.
        if unsafe { libc::pipe2(ends.as_mut_ptr(), libc::O_CLOEXEC) } != 0 {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: just returned by the kernel, and owned by nothing else.
        let stopped = unsafe { OwnedFd::from_raw_fd(ends[0]) };
        // SAFETY: as above.
        let stop = unsafe { OwnedFd::from_raw_fd(ends[1]) };
        let shared = Arc::new(Shared {
            notify,
            watched: Mutex::new(BTreeMap::new()),
            whole,
            tell,
        });
        if whole {
            add_tree(
                &shared,
                &mut crate::lock(&shared.watched),
                root,
                &mut vec![],
            );
        }
        let reading = Arc::clone(&shared);
        std::thread::Builder::new()
            .name("files".into())
            .spawn(move || read(&reading, &stopped))?;
        Ok(Self { shared, stop })
    }

    pub(super) fn listen(&self, dirs: &BTreeSet<PathBuf>) {
        let notify = self.shared.notify.as_raw_fd();
        let mut watched = crate::lock(&self.shared.watched);
        watched.retain(|watch, dir| {
            let kept = dirs.contains(dir);
            if !kept {
                // SAFETY: a plain system call on our descriptor; a watch already gone fails.
                unsafe { libc::inotify_rm_watch(notify, *watch) };
            }
            kept
        });
        let known: BTreeSet<PathBuf> = watched.values().cloned().collect();
        for dir in dirs.difference(&known) {
            add(&self.shared, &mut watched, dir);
        }
    }
}

/// A watch added to folder `dir`; whether the kernel took it.
fn add(shared: &Shared, watched: &mut BTreeMap<i32, PathBuf>, dir: &Path) -> bool {
    let Ok(path) = CString::new(dir.as_os_str().as_bytes()) else {
        return false;
    };
    // SAFETY: `path` is a C string that lives for the call.
    let watch = unsafe { libc::inotify_add_watch(shared.notify.as_raw_fd(), path.as_ptr(), HEARD) };
    if watch >= 0 {
        watched.insert(watch, dir.to_path_buf());
    }
    watch >= 0
}

/// Watches added to `top` and every folder under it (links not followed), up to the most.
///
/// Everything found under it goes into `found`: in a folder that came while the watch ran, what
/// was made in it before its own watch began was never heard of, so it is told as changed.
fn add_tree(
    shared: &Shared,
    watched: &mut BTreeMap<i32, PathBuf>,
    top: &Path,
    found: &mut Vec<PathBuf>,
) {
    let mut left = vec![top.to_path_buf()];
    while let Some(dir) = left.pop() {
        if watched.len() >= MOST_FOLDERS || !add(shared, watched, &dir) {
            continue;
        }
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                left.push(entry.path());
            }
            found.push(entry.path());
        }
    }
}

impl Drop for Stream {
    /// The reader is woken to end, not waited for: the drop may come on the reader's own
    /// thread (its news let go of the last owner) or under a lock that its news waits for.
    fn drop(&mut self) {
        // SAFETY: one byte from a buffer of one, to our own pipe: it wakes the reader.
        unsafe { libc::write(self.stop.as_raw_fd(), [0u8].as_ptr().cast(), 1) };
    }
}

/// The reader: asleep until a watched folder changes or the stream is dropped, then every
/// notice waiting is read and the folders they name are told of, each once.
fn read(shared: &Shared, stopped: &OwnedFd) {
    let mut bytes = [0u8; 16 * 1024];
    loop {
        let mut waits = [
            libc::pollfd {
                fd: shared.notify.as_raw_fd(),
                events: libc::POLLIN,
                revents: 0,
            },
            libc::pollfd {
                fd: stopped.as_raw_fd(),
                events: libc::POLLIN,
                revents: 0,
            },
        ];
        // SAFETY: `waits` holds the two entries the call is told of.
        let ready = unsafe { libc::poll(waits.as_mut_ptr(), 2, -1) };
        let [notify, stop] = waits;
        if stop.revents != 0 {
            return;
        }
        if ready < 0 && io::Error::last_os_error().kind() != io::ErrorKind::Interrupted {
            return;
        }
        if notify.revents == 0 {
            continue;
        }
        // SAFETY: the buffer is valid for writes of its whole length.
        let got = unsafe { libc::read(notify.fd, bytes.as_mut_ptr().cast(), bytes.len()) };
        let Some(read) = usize::try_from(got).ok().and_then(|got| bytes.get(..got)) else {
            continue;
        };
        if let Some(change) = heard(shared, read) {
            (shared.tell)(change);
        }
    }
}

/// What the notices in `read` say: each is a header (the watch, what happened, a cookie, the
/// length of a name) and that name, which only a whole subtree's watch needs: a folder listened
/// to is read again whole.
fn heard(shared: &Shared, mut read: &[u8]) -> Option<Change> {
    const HEADER: usize = 16;
    let mut watched = crate::lock(&shared.watched);
    let (mut all, mut dirs) = (false, vec![]);
    while let Some((header, rest)) = read.split_at_checked(HEADER) {
        let field = |at: usize| {
            (header.get(at..at + 4))
                .and_then(|four| <[u8; 4]>::try_from(four).ok())
                .map_or(0, u32::from_ne_bytes)
        };
        let (watch, mask, named) = (field(0).cast_signed(), field(4), field(12));
        let named = usize::try_from(named).unwrap_or(usize::MAX);
        let name = rest.get(..named).unwrap_or_default();
        read = rest.get(named..).unwrap_or_default();
        let dir = watched.get(&watch).cloned();
        if mask & libc::IN_Q_OVERFLOW != 0 {
            all = true;
        } else if let Some(base) = dir.as_ref().filter(|_| shared.whole) {
            let name = name.split(|byte| *byte == 0).next().unwrap_or_default();
            let path = base.join(std::ffi::OsStr::from_bytes(name));
            // A folder that came is watched too, and all under it.
            if mask & libc::IN_ISDIR != 0 && mask & (libc::IN_CREATE | libc::IN_MOVED_TO) != 0 {
                let mut found = vec![];
                add_tree(shared, &mut watched, &path, &mut found);
                for came in found {
                    if !dirs.contains(&came) {
                        dirs.push(came);
                    }
                }
            }
            if !dirs.contains(&path) {
                dirs.push(path);
            }
        } else if let Some(dir) = dir
            && !dirs.contains(&dir)
        {
            dirs.push(dir);
        }
        // The kernel let go of the watch (its folder is gone): its number may be given again.
        if mask & libc::IN_IGNORED != 0 {
            watched.remove(&watch);
        }
    }
    match (all, dirs.is_empty()) {
        (true, _) => Some(Change::All),
        (false, false) if shared.whole => Some(Change::Paths(dirs)),
        (false, false) => Some(Change::Dirs(dirs)),
        (false, true) => None,
    }
}
