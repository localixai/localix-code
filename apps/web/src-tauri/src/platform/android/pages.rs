//! The in-app browser on Android (TERM-136): web pages inside the window, as the ui asks them of a
//! platform (`tauri-pages.ts` on the page's side), behind the same commands and the same `page`
//! event as the Mac's. Each page is an Android `WebView` of its own laid over the page's slot
//! above the app's web view (the phone plugin's `pages`, `PagesPlugin.kt`, `PageView.kt`). A page
//! reaches nothing of the app: no bridge of the app's, no file or content access, its cookies and
//! storage in a profile of its own where the phone's web view has profiles, and only the
//! addresses the policy names (`crate::pages::policy`). The commands only check and queue what
//! was asked; one thread of the pages' own (`work.rs`) does it in order and keeps every page, as
//! the Mac's main thread does, since each call to Kotlin waits for Android's main thread. The
//! agent's hands are not carried here: the shell names `pages` and not `page-hands`.

mod work;

use std::collections::BTreeSet;
use std::sync::{Mutex, PoisonError};

use tauri::{Manager, WebviewWindow};

use crate::pages::asks::{Going, MOST_PAGES, Place, Size};
use crate::pages::scripts::{FindAsk, Marks};
use work::Job;

/// The pages opened and not yet closed, by id: the limit is held as the ui asks, so an open past
/// it is refused to the ui as the Mac refuses it.
static OPENED: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

/// Queues `job` for the pages' thread, which starts with the first.
fn queue(window: &WebviewWindow, job: Job) -> Result<(), String> {
    work::send(window.app_handle(), job)
}

/// Forgets page `id` from `OPENED` once it is closed or was not queued.
fn forget(id: &str) {
    OPENED
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .remove(id);
}

/// Starts page `id` at `url` in `window`; a page already live changes nothing.
#[tauri::command]
pub(crate) fn page_open(window: WebviewWindow, id: String, url: String) -> Result<(), String> {
    {
        let mut opened = OPENED.lock().unwrap_or_else(PoisonError::into_inner);
        if opened.contains(&id) {
            return Ok(());
        }
        if opened.len() >= MOST_PAGES {
            return Err(format!("at most {MOST_PAGES} pages are open at once"));
        }
        opened.insert(id.clone());
    }
    let label = window.label().to_owned();
    let result = queue(
        &window,
        Job::Open {
            label,
            id: id.clone(),
            url,
        },
    );
    if result.is_err() {
        forget(&id);
    }
    result
}

/// Ends page `id`: its view and what it holds go.
#[tauri::command]
pub(crate) fn page_close(window: WebviewWindow, id: String) -> Result<(), String> {
    forget(&id);
    queue(&window, Job::Close { id })
}

/// Lays page `id` over `place`, or hides it; a word older than the last one is dropped.
#[tauri::command]
pub(crate) fn page_place(
    window: WebviewWindow,
    id: String,
    place: Option<Place>,
    revision: u64,
) -> Result<(), String> {
    queue(
        &window,
        Job::Place {
            id,
            place,
            revision,
        },
    )
}

/// Back, Forward, Reload, Stop, or an address typed, in page `id`.
#[tauri::command]
pub(crate) fn page_go(window: WebviewWindow, id: String, to: Going) -> Result<(), String> {
    queue(&window, Job::Go { id, to })
}

/// A step of find in page `id`; where it stands is told as `found` under `ask`.
#[tauri::command]
pub(crate) fn page_find(
    window: WebviewWindow,
    id: String,
    find: FindAsk,
    ask: u64,
) -> Result<(), String> {
    queue(&window, Job::Find { id, find, ask })
}

/// Lays page `id` out at a size of its own, or its slot's with none.
#[tauri::command]
pub(crate) fn page_size(
    window: WebviewWindow,
    id: String,
    size: Option<Size>,
) -> Result<(), String> {
    queue(&window, Job::Size { id, size })
}

/// The person picks an element of page `id`; what was picked is told as `picked` under `ask`.
#[tauri::command]
pub(crate) fn page_pick(window: WebviewWindow, id: String, ask: u64) -> Result<(), String> {
    queue(&window, Job::Pick { id, ask })
}

/// Shows the person's comments in page `id`, in the place of those before.
#[tauri::command]
pub(crate) fn page_marks(window: WebviewWindow, id: String, marks: Marks) -> Result<(), String> {
    queue(&window, Job::Marks { id, marks })
}

/// Lets go of the pick under way in page `id`, which is told as nothing picked.
#[tauri::command]
pub(crate) fn page_unpick(window: WebviewWindow, id: String) -> Result<(), String> {
    queue(&window, Job::Unpick { id })
}
