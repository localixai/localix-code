//! Bounded single-writer background sink for `daemon.log` and `access.log` (P2, S6): owns the
//! `Appender` exclusively on one thread so rotation never races across tasks and `daemon.log`
//! appends never stall the shell task on disk I/O.

use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::Duration;

use localixd_fs::append::{Appender, LOG_FILE_BYTES};

/// Bounded queue of formatted log lines awaiting the background writer thread (S6).
const LOG_QUEUE: usize = 1024;
/// Bound on waiting for queued lines to flush before tail reads or process exit.
const FLUSH_WITHIN: Duration = Duration::from_millis(500);

enum LogMsg {
    Line(Vec<u8>),
    WriteSync(Vec<u8>, mpsc::SyncSender<()>),
    Flush(mpsc::SyncSender<()>),
}

/// Non-blocking single-writer sink for `daemon.log` and serialized writer for `access.log`.
#[derive(Debug)]
pub(super) struct LogSink {
    path: PathBuf,
    tx: mpsc::SyncSender<LogMsg>,
}

impl LogSink {
    pub(super) fn start(path: PathBuf, name: &'static str) -> &'static Self {
        let appender = Appender::new(path.clone(), LOG_FILE_BYTES);
        let (tx, rx) = mpsc::sync_channel::<LogMsg>(LOG_QUEUE);
        let _thread = std::thread::Builder::new()
            .name(name.to_owned())
            .spawn(move || {
                while let Ok(msg) = rx.recv() {
                    match msg {
                        LogMsg::Line(bytes) => drop(appender.append(&bytes)),
                        LogMsg::WriteSync(bytes, done) => {
                            drop(appender.append(&bytes));
                            let _sent = done.send(());
                        }
                        LogMsg::Flush(done) => {
                            let _sent = done.send(());
                        }
                    }
                }
            });
        Box::leak(Box::new(Self { path, tx }))
    }

    pub(super) fn path(&self) -> &Path {
        &self.path
    }

    pub(super) fn write(&self, bytes: Vec<u8>) {
        // Full disk or stalled I/O: the line is dropped rather than stalling the daemon.
        drop(self.tx.try_send(LogMsg::Line(bytes)));
    }

    pub(super) fn write_sync(&self, bytes: Vec<u8>) {
        let (done, waited) = mpsc::sync_channel(1);
        if self.tx.try_send(LogMsg::WriteSync(bytes, done)).is_ok() {
            let _waited = waited.recv_timeout(FLUSH_WITHIN);
        }
    }

    pub(super) fn flush(&self) {
        let (done, waited) = mpsc::sync_channel(1);
        if self.tx.try_send(LogMsg::Flush(done)).is_ok() {
            let _waited = waited.recv_timeout(FLUSH_WITHIN);
        }
    }
}
