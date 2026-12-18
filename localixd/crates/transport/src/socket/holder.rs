//! The file beside the socket (`daemon.sock` → `daemon.pid`, its owner's alone, 0600 on Unix) that names the process bound to
//! it, and the lock that makes a claim one step: a claim holds the file's lock from the look at
//! the socket to the pid written, so two daemons started at once never both bind (S4: one `serve`
//! holds a folder), and the one that loses reads the winner's pid whole. The lock is the system's
//! (`flock` through std), released when the file is closed, by a process that ends too.

use std::fs::{File, OpenOptions};
use std::io::{self, Read as _, Seek as _, SeekFrom, Write as _};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use localixd_os::{Native, PrivateFiles as _};

/// The pid file of the socket at `socket`.
pub(super) fn pid_path(socket: &Path) -> PathBuf {
    socket.with_extension("pid")
}

/// The pid file, its lock held until dropped.
pub(super) struct Held(Arc<File>);

impl Held {
    /// Opens the pid file (made 0600 when missing, narrowed when wider) and waits for its lock,
    /// off the runtime's threads: another claim holds it only for as long as its claim takes.
    pub(super) async fn take(socket: &Path) -> io::Result<Self> {
        let path = pid_path(socket);
        let locked = tokio::task::spawn_blocking(move || {
            let mut options = OpenOptions::new();
            options.read(true).write(true).create(true).truncate(false);
            let file = Native::open_private(&mut options, &path)?;
            Native::make_file_private(&file)?;
            file.lock()?;
            Ok::<_, io::Error>(file)
        });
        locked
            .await
            .map_err(io::Error::other)?
            .map(|file| Self(Arc::new(file)))
    }

    /// Opens an existing pid file and waits for its lock; none when there is no file (no daemon
    /// ever claimed the socket).
    pub(super) async fn existing(socket: &Path) -> io::Result<Option<Self>> {
        let path = pid_path(socket);
        let locked = tokio::task::spawn_blocking(move || {
            let file = match File::open(&path) {
                Ok(file) => file,
                Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
                Err(error) => return Err(error),
            };
            file.lock()?;
            Ok(Some(file))
        });
        Ok(locked
            .await
            .map_err(io::Error::other)??
            .map(|file| Self(Arc::new(file))))
    }

    /// The pid written in it; none when it holds no number.
    pub(super) async fn pid(&self) -> Option<u32> {
        let file = Arc::clone(&self.0);
        tokio::task::spawn_blocking(move || {
            let mut text = String::with_capacity(16);
            (&*file).seek(SeekFrom::Start(0)).ok()?;
            (&*file).take(32).read_to_string(&mut text).ok()?;
            text.trim().parse().ok()
        })
        .await
        .ok()
        .flatten()
    }

    /// Writes this process's pid in place of what was there, off the runtime's threads.
    pub(super) async fn write_own(&self) -> io::Result<()> {
        let file = Arc::clone(&self.0);
        tokio::task::spawn_blocking(move || {
            file.set_len(0)?;
            (&*file).seek(SeekFrom::Start(0))?;
            (&*file).write_all(format!("{}\n", std::process::id()).as_bytes())?;
            file.sync_data()
        })
        .await
        .map_err(io::Error::other)?
    }
}
