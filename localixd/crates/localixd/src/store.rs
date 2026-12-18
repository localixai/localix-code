//! The store on a thread of its own (async-spawn-blocking): SQLite is synchronous, so its one
//! connection lives off the async threads, takes the core's calls in order from a bounded
//! channel, and sends each answer to the shell's mailbox. Opening it says in the log when the
//! file was migrated, and where the copy of it as it was is kept (AGENTS.md M6).

use std::path::Path;
use std::time::Duration;

use localixd_contracts::ext::models::ModelValue;
use localixd_contracts::ext::prefs::Prefs;
use localixd_contracts::frame::AskId;
use localixd_contracts::store::{ProjectRecord, Store};
use localixd_core::{Input, Level, Log, StoreAnswer, StoreCall};
use localixd_store::{Error, SqliteStore};
use tokio::sync::mpsc;

use crate::adapters::Mailbox;
use crate::log::Logger;
use crate::shell::Mail;

/// How many calls wait for the store before the shell waits to send another.
const QUEUE: usize = 256;
/// Bound on waiting for pending SQLite writes and `store.close()` during shutdown.
const CLOSE_WITHIN: Duration = Duration::from_secs(2);

/// The store at `path`, made or migrated as it needs. A migration is logged at `warn`, the level
/// a default log keeps: the person's file changed format, and the copy to go back to is named.
pub(crate) fn open(path: &Path, log: Logger) -> Result<SqliteStore, Error> {
    let store = SqliteStore::open(path)?;
    if let Some(migrated) = store.migrated() {
        let said = Log::new(Level::Warn, "store.migrated")
            .with("from", migrated.from)
            .with("to", migrated.to);
        let said = match &migrated.backup {
            Some(backup) => said.with("backup", backup.display()),
            None => said,
        };
        log.write(&said);
    }
    Ok(store)
}

/// The store's end the executor sends to, and its thread's handles for clean close on shutdown.
#[derive(Debug)]
pub struct StoreLink {
    send: Option<mpsc::Sender<(AskId, StoreCall)>>,
    task: Option<tokio::task::JoinHandle<()>>,
    forwarder: Option<tokio::task::JoinHandle<()>>,
}

impl StoreLink {
    /// Starts the store's thread over `store`, answering into `mailbox` through one bounded FIFO
    /// forwarder task so a full mailbox neither deadlocks the SQLite thread nor spawns unbounded
    /// tasks (P2, S6).
    #[must_use]
    pub fn start(mut store: SqliteStore, mailbox: Mailbox) -> Self {
        let (send, mut calls) = mpsc::channel::<(AskId, StoreCall)>(QUEUE);
        let (reply_tx, mut reply_rx) = mpsc::channel::<Mail<crate::adapters::Accepted>>(QUEUE * 4);
        let forwarder = tokio::spawn(async move {
            while let Some(mail) = reply_rx.recv().await {
                if mailbox.send(mail).await.is_err() {
                    break;
                }
            }
        });
        let task = tokio::task::spawn_blocking(move || {
            while let Some((ask, call)) = calls.blocking_recv() {
                let answer = answer(&mut store, call);
                let mail = Mail::Input(Input::Store(ask, answer));
                if reply_tx.blocking_send(mail).is_err() {
                    break;
                }
            }
            drop(store.close());
        });
        Self {
            send: Some(send),
            task: Some(task),
            forwarder: Some(forwarder),
        }
    }

    /// Hands the store one call; a store gone answers nothing, and the shell is ending then.
    pub async fn call(&self, ask: AskId, call: StoreCall) {
        if let Some(send) = &self.send {
            drop(send.send((ask, call)).await);
        }
    }

    /// Closes the store channel and waits up to [`CLOSE_WITHIN`] for queued writes and
    /// `SqliteStore::close` to finish before the runtime shuts down.
    pub async fn close(&mut self) {
        self.send.take();
        if let Some(task) = self.task.take() {
            drop(tokio::time::timeout(CLOSE_WITHIN, task).await);
        }
        if let Some(forwarder) = self.forwarder.take() {
            forwarder.abort();
        }
    }
}

/// One call carried out.
fn answer(store: &mut SqliteStore, call: StoreCall) -> StoreAnswer {
    let answered = match call {
        StoreCall::IdFor {
            harness,
            harness_session,
            cwd,
        } => store
            .id_for(&harness, &harness_session, &cwd)
            .map(StoreAnswer::Id),
        StoreCall::Get(id) => store.get(&id).map(StoreAnswer::Record),
        StoreCall::Find {
            harness,
            harness_session,
        } => store
            .find(&harness, &harness_session)
            .map(StoreAnswer::Found),
        StoreCall::Rebind {
            id,
            harness,
            harness_session,
        } => store
            .rebind(&id, &harness, &harness_session)
            .map(|()| StoreAnswer::Done),
        StoreCall::Remove(id) => store.remove(&id).map(|()| StoreAnswer::Done),
        StoreCall::Rename { id, title } => store.rename(&id, &title).map(|()| StoreAnswer::Done),
        StoreCall::Facts(harness) => store
            .facts(&harness)
            .map(|facts| StoreAnswer::Facts(Box::new(facts))),
        StoreCall::SaveFacts { harness, change } => store
            .save_facts(&harness, &change)
            .map(|()| StoreAnswer::Done),
        StoreCall::Records(keys) => store.records(&keys).map(StoreAnswer::Records),
        StoreCall::Keep(id) => store.keep(&id).map(|()| StoreAnswer::Done),
        StoreCall::SetFavorites(favorites) => {
            let values: Vec<String> = favorites
                .iter()
                .map(|value| value.as_str().to_owned())
                .collect();
            store.set_favorites(&values).map(|()| StoreAnswer::Done)
        }
        StoreCall::SetPref { key, value } => {
            let text = value.as_ref().map(serde_json::Value::to_string);
            store
                .set_pref(key.as_str(), text.as_deref())
                .map(|()| StoreAnswer::Done)
        }
        StoreCall::SaveWork(write) => Ok(Store::save_work(store, &write).map_or_else(
            |error| StoreAnswer::Failed(error.to_string()),
            |()| StoreAnswer::Done,
        )),
        // Through the port, which turns records into rows; its error is said as any other's.
        StoreCall::SetProjects(projects) => Ok(Store::set_projects(store, &projects).map_or_else(
            |error| StoreAnswer::Failed(error.to_string()),
            |()| StoreAnswer::Done,
        )),
    };
    answered.unwrap_or_else(|error| StoreAnswer::Failed(error.to_string()))
}

/// What the person chose that the store keeps for every client, read once at boot.
#[derive(Debug)]
pub(crate) struct Chosen {
    /// The models the person starred, the first starred first.
    pub(crate) favorites: Vec<ModelValue>,
    /// The settings the person's clients keep.
    pub(crate) prefs: Prefs,
    /// The projects the person opened.
    pub(crate) projects: Vec<ProjectRecord>,
    /// The person's work: project identities, tasks, receipts.
    pub(crate) work: localixd_contracts::store::WorkKept,
}

/// The models the person starred, the settings and the projects, as the store kept them; each is
/// none when
/// it cannot be read, said in the log (the list is then written whole at the next change, and a
/// setting kept again when a client sets it).
pub(crate) fn chosen(store: &SqliteStore, log: Logger) -> Chosen {
    let favorites = Store::favorites(store).unwrap_or_else(|error| {
        log.write(&Log::new(Level::Warn, "store.favorites_unread").with("error", error));
        Vec::new()
    });
    let prefs = Store::prefs(store).unwrap_or_else(|error| {
        log.write(&Log::new(Level::Warn, "store.prefs_unread").with("error", error));
        Prefs::new()
    });
    let projects = Store::projects(store).unwrap_or_else(|error| {
        log.write(&Log::new(Level::Warn, "store.projects_unread").with("error", error));
        Vec::new()
    });
    let work = Store::work(store).unwrap_or_else(|error| {
        log.write(&Log::new(Level::Warn, "store.work_unread").with("error", error));
        localixd_contracts::store::WorkKept::default()
    });
    Chosen {
        favorites,
        prefs,
        projects,
        work,
    }
}
