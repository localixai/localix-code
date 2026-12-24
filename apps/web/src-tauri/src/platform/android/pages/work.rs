//! The pages' own thread on Android (TERM-136): every page kept by id with what it shows
//! (`crate::pages::watch`), where the ui placed it and at what size, and each ask of the ui and
//! each word of a page's view done here in the order it came, so nothing waits on another's lock
//! and each call to Kotlin (which waits for Android's main thread) is made off the main thread
//! and off the app's IPC. What a page tells is told to the window that opened it as the `page`
//! event (`crate::pages::told`).

use std::collections::HashMap;
use std::sync::OnceLock;
use std::sync::mpsc::{self, Receiver, Sender};

use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_localix_phone::pages::Pages as Native;

use crate::pages::asks::{Going, Named, Place, Size};
use crate::pages::geometry::Rect;
use crate::pages::heard::{Heard, heard_on, ran};
use crate::pages::laid::{Screen, laid};
use crate::pages::policy::{self, ALLOWED};
use crate::pages::scripts::{FindAsk, Marks, UNPICK, find_call, marks_call, pick_call};
use crate::pages::state::{ANDROID_DOMAIN, Unloaded};
use crate::pages::told::{EVENT, Told};
use crate::pages::watch::Watch;

/// The pick's way back: the listener `PageView.kt` gives each document of the page, taken as the
/// pick starts, so a script of the page that replaces it later does not catch the answer.
const POST: &str = "((port) => (body) => port.postMessage(body))(globalThis.localixPages)";

/// What the pages' thread does next.
pub(super) enum Job {
    Open {
        label: String,
        id: String,
        url: String,
    },
    Close {
        id: String,
    },
    Place {
        id: String,
        place: Option<Place>,
        revision: u64,
    },
    Size {
        id: String,
        size: Option<Size>,
    },
    Go {
        id: String,
        to: Going,
    },
    Find {
        id: String,
        find: FindAsk,
        ask: u64,
    },
    Pick {
        id: String,
        ask: u64,
    },
    Unpick {
        id: String,
    },
    Marks {
        id: String,
        marks: Marks,
    },
    /// A word of a page's view, as Kotlin sent it.
    Heard(String),
}

/// The pages' thread's queue, made with the first job.
static WORK: OnceLock<Sender<Job>> = OnceLock::new();

/// Queues `job`; an error when the pages' thread could not start or has ended.
pub(super) fn send(app: &AppHandle, job: Job) -> Result<(), String> {
    WORK.get_or_init(|| start(app.clone()))
        .send(job)
        .map_err(|_| "the pages' thread has ended".to_owned())
}

/// Starts the pages' thread, which first gives Kotlin the channel every page's words come back by.
fn start(app: AppHandle) -> Sender<Job> {
    let (jobs, queue) = mpsc::channel();
    let words = jobs.clone();
    // Without its thread the queue's end is dropped, so every job is refused to the ui.
    drop(
        std::thread::Builder::new()
            .name("pages".to_owned())
            .spawn(move || Keeper::run(app, words, queue)),
    );
    jobs
}

/// A page: the window it tells, what it shows, where the ui placed it and at what size, and
/// whether its pick can answer.
struct Kept {
    label: String,
    watch: Watch,
    place: Option<Rect>,
    revision: u64,
    size: Option<(f64, f64)>,
    messages: bool,
    /// Its renderer ended and Kotlin took the view away: Try Again makes one anew.
    gone: bool,
}

/// The pages' thread's own state: every page by id.
struct Keeper {
    app: AppHandle,
    kept: HashMap<String, Kept>,
}

impl Keeper {
    fn run(app: AppHandle, words: Sender<Job>, queue: Receiver<Job>) {
        let events = Channel::new(move |body| {
            if let InvokeResponseBody::Json(text) = body {
                // A word after the thread ended has no one to hear it.
                drop(words.send(Job::Heard(text)));
            }
            Ok(())
        });
        let mut keeper = Self {
            app,
            kept: HashMap::new(),
        };
        if let Some(native) = keeper.app.try_state::<Native<Wry>>() {
            drop(native.listen(events));
        }
        for job in queue {
            keeper.take(job);
        }
    }

    fn take(&mut self, job: Job) {
        let app = self.app.clone();
        let Some(native) = app.try_state::<Native<Wry>>() else {
            return;
        };
        let native = native.inner();
        match job {
            Job::Open { label, id, url } => self.open(native, label, id, &url),
            Job::Close { id } => {
                if self.kept.remove(&id).is_some() {
                    drop(native.close(&id));
                }
            }
            Job::Place {
                id,
                place,
                revision,
            } => {
                let Some(kept) = self.kept.get_mut(&id) else {
                    return;
                };
                if revision < kept.revision {
                    return;
                }
                kept.revision = revision;
                kept.place = place.map(|place| place.rect);
                lay(native, &id, kept);
            }
            Job::Size { id, size } => {
                let Some(kept) = self.kept.get_mut(&id) else {
                    return;
                };
                kept.size = size.map(|size| (size.width, size.height));
                lay(native, &id, kept);
            }
            Job::Go { id, to } => self.go(native, &id, to),
            Job::Find { id, find, ask } => self.find(native, &id, &find, ask),
            Job::Pick { id, ask } => self.pick(native, &id, ask),
            Job::Unpick { id } => {
                if self.kept.contains_key(&id) {
                    drop(native.run(&id, UNPICK));
                }
            }
            Job::Marks { id, marks } => {
                if self.kept.contains_key(&id) {
                    drop(native.run(&id, &marks_call(&marks, "null")));
                }
            }
            Job::Heard(text) => {
                let Some((id, heard)) = heard_on(&text) else {
                    return;
                };
                let gone = matches!(heard, Heard::Gone);
                let Some(kept) = self.kept.get_mut(&id) else {
                    return;
                };
                let told = kept.watch.heard(heard);
                tell(&self.app, &kept.label, &told);
                kept.gone |= gone;
            }
        }
    }

    /// Makes page `id` and loads `url` when a page may load it, else says why it did not.
    fn open(&mut self, native: &Native<Wry>, label: String, id: String, url: &str) {
        if self.kept.contains_key(&id) {
            return;
        }
        let mut watch = Watch::new(&id);
        let loads = policy::allowed(url);
        let mut told = Vec::new();
        if loads {
            watch.going();
        } else {
            told.push(watch.unloaded(url, Unloaded::NotWeb));
        }
        let messages = match native.open(&id, loads.then_some(url), &ALLOWED) {
            Ok(opened) => opened.messages,
            Err(error) => {
                eprintln!("a web page's view was not made: {error}");
                told.push(watch.unloaded(url, unmade()));
                false
            }
        };
        tell(&self.app, &label, &told);
        let kept = Kept {
            label,
            watch,
            place: None,
            revision: 0,
            size: None,
            messages,
            gone: false,
        };
        self.kept.insert(id, kept);
    }

    /// A step, or an address typed, in page `id`.
    fn go(&mut self, native: &Native<Wry>, id: &str, to: Going) {
        let Some(kept) = self.kept.get_mut(id) else {
            return;
        };
        if kept.gone {
            let url = match to {
                Going::Address { url } => url,
                Going::Step(_) => kept.watch.url().to_owned(),
            };
            return self.anew(native, id, &url);
        }
        match to {
            Going::Address { url } if policy::allowed(&url) => {
                kept.watch.going();
                drop(native.load(id, &url));
            }
            Going::Address { url } => {
                let told = kept.watch.unloaded(&url, Unloaded::NotWeb);
                tell(&self.app, &kept.label, &[told]);
            }
            Going::Step(step) => {
                if !matches!(step, Named::Stop) {
                    kept.watch.going();
                }
                drop(native.go(id, step.word()));
            }
        }
    }

    /// Page `id`, whose renderer ended, made anew at `url` where the last one stood.
    fn anew(&mut self, native: &Native<Wry>, id: &str, url: &str) {
        let Some(old) = self.kept.remove(id) else {
            return;
        };
        self.open(native, old.label, id.to_owned(), url);
        if let Some(kept) = self.kept.get_mut(id) {
            kept.place = old.place;
            kept.revision = old.revision;
            kept.size = old.size;
            lay(native, id, kept);
        }
    }

    /// A step of find in page `id`, told as `found` under `ask` (nothing found without a page).
    fn find(&self, native: &Native<Wry>, id: &str, find: &FindAsk, ask: u64) {
        let Some(kept) = self.kept.get(id) else {
            return;
        };
        let answer = native.run(id, &find_call(find)).ok().flatten();
        let text = answer.as_deref().and_then(ran);
        let told = kept.watch.found(ask, text.as_deref());
        tell(&self.app, &kept.label, &[told]);
    }

    /// The person picks an element of page `id`; given up at once when it cannot start.
    fn pick(&mut self, native: &Native<Wry>, id: &str, ask: u64) {
        let Some(kept) = self.kept.get_mut(id) else {
            return;
        };
        let mut told = kept.watch.picking(ask);
        let started = kept.messages
            && native
                .pick(id, &pick_call(ask, POST))
                .ok()
                .flatten()
                .and_then(|answer| ran(&answer))
                .is_some_and(|said| said == "picking");
        if !started {
            told.extend(kept.watch.pick_failed(ask));
        }
        tell(&self.app, &kept.label, &told);
    }
}

/// Lays `kept`'s page where the ui last placed it, at its size, or hides it.
fn lay(native: &Native<Wry>, id: &str, kept: &Kept) {
    let shown = kept.place.and_then(|place| {
        let screen: Screen = native.screen().ok()?;
        Some(laid(screen, place, kept.size))
    });
    drop(native.show(id, shown.as_ref()));
}

/// Why a page whose view could not be made shows nothing.
fn unmade() -> Unloaded {
    Unloaded::Error {
        domain: ANDROID_DOMAIN.to_owned(),
        code: -1,
        said: String::new(),
    }
}

/// Tells window `label` each of `told`; a window gone meanwhile hears nothing.
fn tell(app: &AppHandle, label: &str, told: &[Told]) {
    for one in told {
        drop(app.emit_to(label, EVENT, one));
    }
}
