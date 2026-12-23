//! The harnesses' process groups, kept on disk so that none outlives a daemon killed with SIGKILL
//! (docs/harnesses.md "How a harness runs"; no `PR_SET_PDEATHSIG`, which needs `unsafe`: P5). Each
//! running daemon keeps its own file, `harness-groups/<pid>.json` in its folder (0600, written
//! whole and renamed into place): its own pid and start time, and each group it started with its
//! leader's start time. A daemon of the same folder may run beside it (`serve` and
//! `acp --embedded`), so one file each and none shared. At start a daemon takes over the file of
//! every daemon of its folder that no longer runs, keeps their groups in its own file until they
//! are gone, and stops each that is still the group that leader started (`table`): SIGTERM,
//! SIGKILL after the grace.
//!
//! One task owns the file (P2): the adapters tell it of each harness started and ended through
//! a bounded channel, and it answers nothing, so a harness never waits for the disk.

mod table;

use std::path::{Path, PathBuf};

use localixd_core::{Level, Log};
use localixd_fs::builds::{Unpacked, replace_private};
use localixd_os::{Native, PrivateFiles as _};
use localixd_process::{STOP_GRACE, stop_left_group};
use serde_json::{Value, json};
use tokio::sync::{mpsc, watch};
use tokio::task::JoinSet;

use crate::log::Logger;
use table::{Record, Table};

/// The folder of the daemon's folder the files are in.
pub const FOLDER: &str = "harness-groups";

/// How many notes wait for the task before a sender waits (S6).
const NOTES: usize = 64;

/// What the adapters tell the task: a harness's group started, or ended, by its leader's pid.
#[derive(Debug, Clone, Copy)]
enum Note {
    Started(u32),
    Ended(u32),
}

/// Where the adapters tell of each harness's group; none for a run that keeps no file.
#[derive(Debug, Clone, Default)]
pub struct Keeper {
    send: Option<mpsc::Sender<Note>>,
    done: Option<watch::Receiver<bool>>,
}

impl Keeper {
    /// Starts the task that keeps this daemon's file in `home` and stops what earlier daemons of
    /// `home` left.
    #[must_use]
    pub fn start(home: &Path, log: Logger) -> Self {
        let (send, notes) = mpsc::channel(NOTES);
        let (done_tx, done) = watch::channel(false);
        let folder = home.join(FOLDER);
        tokio::spawn(async move {
            keep(folder, log, notes).await;
            done_tx.send_replace(true);
        });
        Self {
            send: Some(send),
            done: Some(done),
        }
    }

    /// The harness led by `pid` started.
    pub async fn started(&self, pid: Option<u32>) {
        self.note(pid.map(Note::Started)).await;
    }

    /// The harness led by `pid` ended, its group stopped.
    pub async fn ended(&self, pid: Option<u32>) {
        self.note(pid.map(Note::Ended)).await;
    }

    /// Closes this keeper's channel and waits briefly for pending group file updates to flush (S3).
    pub async fn close(&mut self) {
        self.send = None;
        if let Some(mut done) = self.done.take() {
            drop(
                tokio::time::timeout(
                    std::time::Duration::from_secs(2),
                    done.wait_for(|finished| *finished),
                )
                .await,
            );
        }
    }

    async fn note(&self, note: Option<Note>) {
        if let (Some(send), Some(note)) = (&self.send, note) {
            // The task gone (the daemon ending) has nothing more to keep.
            let _gone = send.send(note).await;
        }
    }
}

/// This daemon's file: who wrote it, and the groups it holds.
struct Kept {
    path: PathBuf,
    daemon: Record,
    groups: Vec<Record>,
}

impl Kept {
    fn text(&self) -> String {
        let groups: Vec<Value> = self
            .groups
            .iter()
            .map(|group| json!({ "group": group.id, "started": group.started }))
            .collect();
        let daemon = json!({ "pid": self.daemon.id, "started": self.daemon.started });
        json!({ "daemon": daemon, "groups": groups }).to_string()
    }

    /// Writes the file as it is now (removed when it holds no group), off the runtime's threads.
    async fn save(&self, log: Logger) {
        let (path, text, empty) = (self.path.clone(), self.text(), self.groups.is_empty());
        let saved = tokio::task::spawn_blocking(move || {
            if empty {
                remove(&path)
            } else {
                // The log says what the system said, not where (S7).
                replace_private(&path, text.as_bytes()).map_err(|error| {
                    if let Unpacked::Io { source, .. } = error {
                        source
                    } else {
                        std::io::Error::other(error)
                    }
                })
            }
        })
        .await;
        if let Ok(Err(error)) = saved {
            log.write(&Log::new(Level::Warn, "harness.groups_unsaved").with("error", error));
        }
    }
}

/// The task: what earlier daemons left taken over and stopped, then each note kept.
#[expect(
    clippy::cognitive_complexity,
    reason = "over the limit when the lint came (2026-12-23); split when it next changes"
)]
async fn keep(folder: PathBuf, log: Logger, mut notes: mpsc::Receiver<Note>) {
    let me = std::process::id();
    let found = table::everything().await;
    let Some((table, daemon)) = found.and_then(|table| {
        let daemon = table.record(me)?;
        Some((table, daemon))
    }) else {
        log.write(&Log::new(Level::Warn, "harness.groups_unkept").with("why", "process table"));
        while notes.recv().await.is_some() {}
        return;
    };
    let path = folder.join(format!("{me}.json"));
    let left = {
        let (folder, path, table) = (folder.clone(), path.clone(), table.clone());
        tokio::task::spawn_blocking(move || take_over(&folder, &path, &table)).await
    };
    let groups = match left {
        Ok(Ok(groups)) => groups,
        Ok(Err(error)) => {
            log.write(&Log::new(Level::Warn, "harness.groups_unread").with("error", error));
            Vec::new()
        }
        Err(_cancelled) => Vec::new(),
    };
    let mut kept = Kept {
        path,
        daemon,
        groups: groups.clone(),
    };
    kept.save(log).await;
    let mut stopping = JoinSet::new();
    for group in groups {
        stopping.spawn(async move { (group.id, stop_left_group(group.id, STOP_GRACE).await) });
    }
    let mut reaped = 0_usize;
    loop {
        tokio::select! {
            note = notes.recv() => match note {
                Some(note) => noted(&mut kept, note, log).await,
                None => break,
            },
            joined = stopping.join_next(), if !stopping.is_empty() => {
                // A stop that failed to finish (its task panicked) leaves its record for the next
                // start to look at again.
                if let Some(Ok((group, was_there))) = joined {
                    kept.groups.retain(|kept| kept.id != group);
                    reaped = reaped.saturating_add(usize::from(was_there));
                    kept.save(log).await;
                }
                if stopping.is_empty() {
                    log.write(&Log::new(Level::Info, "harness.groups_reaped").with("groups", reaped));
                }
            }
        }
    }
}

async fn noted(kept: &mut Kept, note: Note, log: Logger) {
    match note {
        Note::Started(pid) => {
            // A leader gone before it was looked at left nothing to keep: its group went with it.
            let Some(leader) = table::these(&[pid])
                .await
                .and_then(|table| table.record(pid))
            else {
                return;
            };
            kept.groups.push(leader);
            kept.save(log).await;
            log.write(&Log::new(Level::Debug, "harness.group_kept").with("group", pid));
        }
        Note::Ended(pid) => {
            let before = kept.groups.len();
            kept.groups.retain(|group| group.id != pid);
            if kept.groups.len() != before {
                kept.save(log).await;
            }
        }
    }
}

/// Every file in `folder` of a daemon that no longer runs, read and removed (this daemon's own
/// path is overwritten instead); the groups they hold that are still what their leaders left.
fn take_over(folder: &Path, mine: &Path, table: &Table) -> std::io::Result<Vec<Record>> {
    Native::own_folder(folder)?;
    let mut left = Vec::new();
    for entry in std::fs::read_dir(folder)? {
        let path = entry?.path();
        if path.extension().is_none_or(|ext| ext != "json") {
            continue;
        }
        // A file that does not read as one of ours is not touched: nothing it says can be trusted.
        let Some((daemon, groups)) = std::fs::read_to_string(&path)
            .ok()
            .and_then(|text| read(&text))
        else {
            continue;
        };
        if path != mine && table.running(&daemon) {
            continue;
        }
        left.extend(groups.into_iter().filter(|group| table.still_left(group)));
        if path != mine {
            remove(&path)?;
        }
    }
    Ok(left)
}

/// A file's daemon and groups.
fn read(text: &str) -> Option<(Record, Vec<Record>)> {
    let value: Value = serde_json::from_str(text).ok()?;
    let record = |value: &Value, id: &str| {
        Some(Record {
            id: u32::try_from(value.get(id)?.as_u64()?).ok()?,
            started: value.get("started")?.as_str()?.to_owned(),
        })
    };
    let daemon = record(value.get("daemon")?, "pid")?;
    let groups = value
        .get("groups")?
        .as_array()?
        .iter()
        .map(|group| record(group, "group"))
        .collect::<Option<Vec<_>>>()?;
    Some((daemon, groups))
}

fn remove(path: &Path) -> std::io::Result<()> {
    match std::fs::remove_file(path) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
        Ok(()) | Err(_) => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use localixd_core::Input;

    use super::*;
    use crate::shell::Mail;

    #[test]
    fn a_file_reads_back_as_it_was_written() {
        let kept = Kept {
            path: PathBuf::from("/nowhere/1.json"),
            daemon: Record {
                id: 1,
                started: "Sat Nov 28 10:00:00 2026".to_owned(),
            },
            groups: vec![Record {
                id: 2,
                started: "Sat Nov 28 10:00:01 2026".to_owned(),
            }],
        };
        assert_eq!(read(&kept.text()), Some((kept.daemon, kept.groups)));
        assert_eq!(read("{\"daemon\":{\"pid\":1}}"), None);
    }

    #[tokio::test]
    async fn the_file_is_kept_whole_and_why_it_is_not_is_said_without_its_path() {
        let home = tempfile::tempdir().unwrap();
        let (log, following) = Logger::from_env(None).followable();
        log.tap().unwrap().follow(true);
        let record = |id| Record {
            id,
            started: "Sat Nov 28 10:00:00 2026".to_owned(),
        };
        let mut kept = Kept {
            path: home.path().join("1.json"),
            daemon: record(1),
            groups: vec![record(2)],
        };
        for group in [3, 4] {
            kept.groups.push(record(group));
            kept.save(log).await;
            let written = std::fs::read_to_string(&kept.path).unwrap();
            assert_eq!(written, kept.text());
        }
        let there = std::fs::read_dir(home.path()).unwrap().count();
        assert_eq!(there, 1, "nothing else is left beside it");

        // Under a file, where nothing can be written.
        kept.path = kept.path.join("2.json");
        let refused = std::fs::write(&kept.path, "").unwrap_err();
        kept.save(log).await;
        let (send, mut mail) = mpsc::channel(1);
        let forwarding = tokio::spawn(following.forward(send));
        let Some(Mail::Input(Input::Logged { lines, .. })) = mail.recv().await else {
            panic!("nothing was logged");
        };
        forwarding.abort();
        let said: Value = serde_json::from_str(&lines[0]).unwrap();
        assert_eq!(said["event"], "harness.groups_unsaved");
        assert_eq!(said["error"], refused.to_string());
    }
}
