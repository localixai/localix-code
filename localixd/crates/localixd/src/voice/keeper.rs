//! The one task that changes the daemon's folder `voice/`. The shell never waits for it: what is
//! wanted is one value, the newest standing for all before it, and the task brings the folder to it
//! an item at a time. An item brought is moved into place here alone and only while it is still
//! wanted by the same bring, so a pack removed while it comes never appears after. What hears comes before
//! what speaks, which is ten times as large: the first word is waited for. The disk is waited
//! for on a thread that may wait ([`Keeper::on_disk`]), never on the runtime's own.

use std::collections::BTreeMap;

use localixd_contracts::ext::voice::{LanguageCode, VoiceFault};
use localixd_core::{Level, Log, VoiceEvent, VoiceItem};
use tokio::sync::{mpsc, watch};
use tokio::task::{AbortHandle, JoinSet};

use super::Lines;
use super::bring::{Incoming, NotBrought, bring};
use super::folder::{Folder, Plan};

/// Where an item is to be.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Want {
    /// Here, brought under the core's number.
    Here(u32),
    /// Not here, nor on its way.
    Gone,
}

/// What is wanted of the folder.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(super) struct Wanted {
    pub(super) items: BTreeMap<VoiceItem, Want>,
    pub(super) languages: Option<Vec<LanguageCode>>,
}

/// An item on its way, and what for.
struct Coming {
    item: VoiceItem,
    job: u32,
    plan: Plan,
    task: AbortHandle,
}

/// The task's own state.
struct Keeper {
    folder: Folder,
    events: mpsc::Sender<VoiceEvent>,
    log: Lines,
    /// What was done of what is wanted.
    done: Wanted,
    coming: Vec<Coming>,
    /// What speaks is wanted under this number, and waits until nothing that hears is on its way.
    waits: Option<u32>,
    tasks: JoinSet<Result<Incoming, NotBrought>>,
}

/// Keeps `folder` as `wanted` says until nobody can want anything more, and looks at each file that is said to be `spoilt`.
pub(super) async fn keep(
    folder: Folder,
    (mut wanted, mut spoilt): (watch::Receiver<Wanted>, mpsc::Receiver<String>),
    events: mpsc::Sender<VoiceEvent>,
    log: Lines,
) {
    let mut keeper = Keeper {
        folder,
        events,
        log,
        done: Wanted::default(),
        coming: Vec::new(),
        waits: None,
        tasks: JoinSet::new(),
    };
    let _swept = keeper.on_disk(Folder::sweep).await;
    loop {
        tokio::select! {
            changed = wanted.changed() => {
                if changed.is_err() {
                    return;
                }
                let now = wanted.borrow_and_update().clone();
                keeper.follow(now).await;
            }
            Some(name) = spoilt.recv() => keeper.spoilt(name).await,
            Some(ended) = keeper.tasks.join_next_with_id() => {
                let (id, ended) = match ended {
                    Ok((id, ended)) => (id, ended),
                    Err(error) if error.is_cancelled() => continue,
                    Err(error) => (error.id(), Err(NotBrought {
                        why: VoiceFault::Broken,
                        said: error.to_string(),
                    })),
                };
                if let Some(at) = keeper.coming.iter().position(|it| it.task.id() == id) {
                    let coming = keeper.coming.swap_remove(at);
                    keeper.ended(coming, ended).await;
                    keeper.speech().await;
                }
            }
        }
    }
}

impl Keeper {
    /// Changes the folder and waits for the disk; the next change begins after this one. None, and the
    /// folder as it was known, where the change panicked.
    async fn on_disk<T: Send + 'static>(
        &mut self,
        change: impl FnOnce(&mut Folder) -> T + Send + 'static,
    ) -> Option<T> {
        let mut folder = self.folder.clone();
        let changed = tokio::task::spawn_blocking(move || {
            let done = change(&mut folder);
            (folder, done)
        });
        match changed.await {
            Ok((folder, done)) => {
                self.folder = folder;
                Some(done)
            }
            Err(error) => {
                let line = Log::new(Level::Warn, "voice.folder").with("error", error);
                self.log.write(&line);
                None
            }
        }
    }

    /// Does what is new in `wanted`.
    async fn follow(&mut self, wanted: Wanted) {
        for (item, want) in &wanted.items {
            if self.done.items.get(item) == Some(want) {
                continue;
            }
            self.let_go(item);
            match *want {
                Want::Gone => {
                    let item = item.clone();
                    let _gone = self.on_disk(move |folder| folder.delete(&item)).await;
                }
                Want::Here(job) if *item == VoiceItem::Speech => self.waits = Some(job),
                Want::Here(job) => self.start(item.clone(), job).await,
            }
        }
        self.speech().await;
        if let Some(languages) = &wanted.languages
            && *languages != self.folder.kept().languages
        {
            let languages = languages.clone();
            let _kept = self.on_disk(|folder| folder.choose(languages)).await;
        }
        self.done = wanted;
    }

    /// Begins with what speaks, where it is wanted and nothing that hears is on its way.
    async fn speech(&mut self) {
        if self.coming.is_empty()
            && let Some(job) = self.waits.take()
        {
            self.start(VoiceItem::Speech, job).await;
        }
    }

    /// Stops an item that comes: its task's end is nobody's, and its folder goes with it.
    fn let_go(&mut self, item: &VoiceItem) {
        if *item == VoiceItem::Speech {
            self.waits = None;
        }
        self.coming.retain(|coming| {
            let other = coming.item != *item;
            if !other {
                coming.task.abort();
            }
            other
        });
    }

    async fn start(&mut self, item: VoiceItem, job: u32) {
        let Some(plan) = self.folder.plan(&item) else {
            // The core names only what it was told of at the start.
            let why = VoiceFault::Unsupported;
            return self.say(VoiceEvent::NotBrought { job, why }).await;
        };
        let root = self.folder.root().to_owned();
        let events = self.events.clone();
        let task = (self.tasks).spawn(bring(root, plan.clone(), job, events));
        self.coming.push(Coming {
            item,
            job,
            plan,
            task,
        });
    }

    async fn ended(&mut self, coming: Coming, ended: Result<Incoming, NotBrought>) {
        let Coming { job, plan, .. } = coming;
        let ended = match ended {
            // The folder it came in is removed there too, as the change is over.
            Ok(from) => {
                let put = self.on_disk(move |folder| Ok(folder.put(&plan, from.path())?));
                put.await.unwrap_or_else(|| {
                    Err(NotBrought {
                        why: VoiceFault::Broken,
                        said: "it was not put in its place".to_owned(),
                    })
                })
            }
            Err(error) => Err(error),
        };
        let event = match ended {
            Ok(()) => VoiceEvent::Brought { job },
            Err(NotBrought { why, said }) => {
                (self.log).write(&Log::new(Level::Warn, "voice.not_brought").with("error", said));
                VoiceEvent::NotBrought { job, why }
            }
        };
        self.say(event).await;
    }

    /// A file could not be read: where it is not what was installed, the core is told once it is here no more.
    async fn spoilt(&mut self, name: String) {
        let file = name.clone();
        if let Some(Some((item, size))) = self.on_disk(move |folder| folder.spoilt(&file)).await {
            (self.log).write(&Log::new(Level::Warn, "voice.spoilt").with("file", name));
            self.say(VoiceEvent::Spoilt { item, size }).await;
        }
    }

    async fn say(&self, event: VoiceEvent) {
        // The daemon ends when nobody listens.
        drop(self.events.send(event).await);
    }
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use std::thread::ThreadId;
    use std::time::Duration;

    use super::super::LIST;
    use super::super::manifest::Manifest;
    use super::*;

    /// The daemon's own work goes on while the disk is slow (`async-spawn-blocking`): where a change of
    /// the folder ran is known by the line of one that failed, which is written there and then.
    #[tokio::test]
    async fn no_change_of_the_folder_runs_on_a_thread_of_the_runtime() {
        let home = tempfile::tempdir().unwrap();
        // Neither can be written over nor deleted as a file.
        for name in ["en-ru-uk.tzf", "kept.json"] {
            std::fs::create_dir_all(home.path().join(name).join("full")).unwrap();
        }
        let (say, mut ran) = mpsc::channel::<ThreadId>(16);
        let list = Manifest::parse(LIST).unwrap();
        let failed = Lines::new(move |line| {
            if line.event == "voice.folder" {
                say.try_send(std::thread::current().id()).unwrap();
            }
        });
        let folder = Folder::open(home.path().to_owned(), list, failed);
        let (wanted, wants) = watch::channel(Wanted::default());
        let (events, _heard) = mpsc::channel(1);
        let (_nobody, spoilt) = mpsc::channel(1);
        let keep = keep(folder, (wants, spoilt), events, Lines::new(|_| {}));
        let keeper = tokio::spawn(keep);
        wanted.send_modify(|wanted| {
            let pack = VoiceItem::Pack("en-ru-uk".to_owned().try_into().unwrap());
            wanted.items.insert(pack, Want::Gone);
            wanted.languages = Some(vec!["en".to_owned().try_into().unwrap()]);
        });
        for change in ["the pack deleted", "the languages kept"] {
            let ran = tokio::time::timeout(Duration::from_secs(30), ran.recv());
            let ran = ran.await.unwrap().unwrap();
            assert_ne!(ran, std::thread::current().id(), "{change}");
        }
        drop(wanted);
        keeper.await.unwrap();
    }
}
