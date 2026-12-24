//! The in-app browser on macOS (TERM-136): web pages inside the window, as the ui asks them of a
//! platform (`packages/ui/src/web/web-pages.ts`, `WebPages`; `apps/web/src/host/platform/
//! tauri-pages.ts` on the page's side). Each page is a WebKit view of its own laid over the
//! window's page as a sibling of the app's web view (`localix_macos::pages`, where the native
//! calls are), never a child webview of Tauri's. A page reaches nothing of the app: no bridge, a
//! data store of its own, Localix's scripts only in Localix's content world. Here, with no
//! `unsafe`: the commands, the pages kept by id on the main thread with their windows, the agent's
//! hands and pictures (`hands_commands.rs`, `hands.rs`, `shot.rs`, `waits.rs`) and what it tells
//! its window (`teller.rs`); where each is placed, what it may load, its state, find and pick are
//! every system's (`crate::pages`). Commands without `async` run on the main thread, where AppKit
//! and WebKit are reached.

mod hands;
pub(crate) mod hands_commands;
mod shot;
mod teller;
mod waits;

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use localix_macos::pages::{Cut, Frame, Over, Page, Shown, Step};
use objc2::MainThreadMarker;
use tauri::{AppHandle, Manager, WebviewWindow};

use crate::pages::asks::{Going, MOST_PAGES, Named, Place, Size};
use crate::pages::geometry::{Host, Rect, fitted, in_page, slot_frame};
use crate::pages::policy;
use crate::pages::scripts::{
    FindAsk, Marks, UNPICK, cover_call, find_call, found_of, marks_call, pick_call,
};
use crate::pages::state::Unloaded;
use teller::{Heeded, Teller};

/// The scripts' way back: Localix's own message handler, registered in Localix's world alone.
const POST: &str = "(body) => globalThis.webkit.messageHandlers.localixPages.postMessage(body)";

/// A page, its teller, its window and where the ui last placed it.
struct Kept {
    page: Page,
    teller: Rc<Teller>,
    label: String,
    place: Option<Place>,
    revision: u64,
    size: Option<(f64, f64)>,
}

thread_local! {
    /// The pages by id, on the main thread alone, as their views are.
    static PAGES: RefCell<HashMap<String, Kept>> = RefCell::new(HashMap::new());
}

fn main_thread() -> Result<MainThreadMarker, String> {
    MainThreadMarker::new().ok_or_else(|| "pages are reached on the main thread only".to_owned())
}

/// `work` on page `id`; nothing when there is none (closed meanwhile).
fn with_page<T>(id: &str, work: impl FnOnce(&mut Kept) -> T) -> Option<T> {
    PAGES.with_borrow_mut(|pages| pages.get_mut(id).map(work))
}

/// What of `kept`'s page the ui stands over, in the page's own CSS pixels.
fn covers(kept: &Kept) -> Vec<Rect> {
    let place = kept.place.as_ref();
    place.map_or_else(Vec::new, |place| {
        let cuts = place.cuts.iter();
        cuts.map(|cut| in_page(place.rect, kept.size, cut.rect))
            .collect()
    })
}

/// Lays `kept` where the ui last placed it, at its size, or hides it.
fn lay(kept: &Kept) {
    let host = kept.page.host().map(|host| Host {
        frame: rect_of(host.frame),
        flipped: host.flipped,
        zoom: host.zoom,
    });
    let placed = kept.place.as_ref().zip(host);
    let over = placed.map(|(place, host)| Over {
        cuts: place
            .cuts
            .iter()
            .map(|cut| Cut {
                frame: frame_of(slot_frame(host, cut.rect)),
                radius: cut.radius * host.zoom,
            })
            .collect(),
        still: place.still,
        dim: place.dim,
    });
    let shown = placed.map(|(place, host)| {
        let slot = slot_frame(host, place.rect);
        let (view, _, zoom) = fitted(slot, kept.size);
        Shown {
            slot: frame_of(slot),
            view: frame_of(view),
            zoom,
        }
    });
    kept.page.show(shown, &over.unwrap_or_default());
}

const fn rect_of(frame: Frame) -> Rect {
    Rect {
        x: frame.x,
        y: frame.y,
        width: frame.width,
        height: frame.height,
    }
}

const fn frame_of(rect: Rect) -> Frame {
    Frame {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
    }
}

/// Loads `url` in `kept`'s page when a page may load it; else says why it did not.
fn load(kept: &Kept, url: &str) {
    if !policy::allowed(url) || !kept.page.load(url) {
        kept.teller.unloaded(url, Unloaded::NotWeb);
    }
}

/// Starts page `id` at `url` in `window`; a page already live changes nothing.
#[tauri::command]
pub(crate) fn page_open(window: WebviewWindow, id: String, url: String) -> Result<(), String> {
    let main = main_thread()?;
    if with_page(&id, |_| ()).is_some() {
        return Ok(());
    }
    if PAGES.with_borrow(HashMap::len) >= MOST_PAGES {
        return Err(format!("at most {MOST_PAGES} pages are open at once"));
    }
    let address = window.ns_window().map_err(|error| error.to_string())? as usize;
    let teller = Teller::new(window.app_handle().clone(), window.label(), &id);
    let heeded = Box::new(Heeded(Rc::clone(&teller)));
    let page =
        Page::open(main, address, heeded).ok_or("the window has no view to show pages in")?;
    let kept = Kept {
        page,
        teller,
        label: window.label().to_owned(),
        place: None,
        revision: 0,
        size: None,
    };
    load(&kept, &url);
    PAGES.with_borrow_mut(|pages| pages.insert(id, kept));
    Ok(())
}

/// Ends page `id`: its view and what it holds go.
#[tauri::command]
pub(crate) fn page_close(id: String) -> Result<(), String> {
    main_thread()?;
    // Dropped outside the borrow: the view's teardown may call back into nothing of ours.
    let gone = PAGES.with_borrow_mut(|pages| pages.remove(&id));
    if let Some(kept) = &gone {
        kept.teller.settle("the page was closed");
    }
    drop(gone);
    Ok(())
}

/// Lays page `id` over `place`, or hides it; a word older than the last one is dropped.
#[tauri::command]
pub(crate) fn page_place(id: String, place: Option<Place>, revision: u64) -> Result<(), String> {
    main_thread()?;
    with_page(&id, |kept| {
        if revision < kept.revision {
            return;
        }
        kept.revision = revision;
        let covered = covers(kept);
        kept.place = place;
        lay(kept);
        let covers = covers(kept);
        if covers != covered {
            kept.page.run(&cover_call(&covers), |_| {});
        }
    });
    Ok(())
}

/// Back, Forward, Reload, Stop, or an address typed, in page `id`.
#[tauri::command]
pub(crate) fn page_go(id: String, to: Going) -> Result<(), String> {
    main_thread()?;
    with_page(&id, |kept| match to {
        Going::Address { url } => load(kept, &url),
        Going::Step(Named::Back) if kept.teller.returns() => {}
        Going::Step(step) => kept.page.go(match step {
            Named::Back => Step::Back,
            Named::Forward => Step::Forward,
            Named::Reload => Step::Reload,
            Named::Stop => Step::Stop,
        }),
    });
    Ok(())
}

/// A step of find in page `id`; where it stands is told as `found` under `ask`.
#[tauri::command]
pub(crate) fn page_find(id: String, find: FindAsk, ask: u64) -> Result<(), String> {
    main_thread()?;
    with_page(&id, |kept| {
        let teller = Rc::clone(&kept.teller);
        kept.page.run(&find_call(&find), move |answer| {
            let found = answer
                .ok()
                .and_then(|text| found_of(&text))
                .unwrap_or_default();
            teller.found(ask, found);
        });
    })
    .ok_or_else(|| format!("no page {id}"))
}

/// Lays page `id` out at a size of its own, or its slot's with none.
#[tauri::command]
pub(crate) fn page_size(id: String, size: Option<Size>) -> Result<(), String> {
    main_thread()?;
    with_page(&id, |kept| {
        kept.size = size.map(|size| (size.width, size.height));
        lay(kept);
    });
    Ok(())
}

/// The person picks an element of page `id`; what was picked is told as `picked` under `ask`.
#[tauri::command]
pub(crate) fn page_pick(id: String, ask: u64) -> Result<(), String> {
    main_thread()?;
    with_page(&id, |kept| {
        let teller = Rc::clone(&kept.teller);
        kept.page.run(&pick_call(ask, POST), move |answer| {
            // A pick that could not start ends at once, as given up.
            if answer.is_err() {
                teller.picked(ask, None);
            }
        });
    })
    .ok_or_else(|| format!("no page {id}"))
}

/// Shows the person's comments in page `id`, in the place of those before.
#[tauri::command]
pub(crate) fn page_marks(id: String, marks: Marks) -> Result<(), String> {
    main_thread()?;
    with_page(&id, |kept| kept.page.run(&marks_call(&marks, POST), |_| {}));
    Ok(())
}

/// Lets go of the pick under way in page `id`, which is told as nothing picked.
#[tauri::command]
pub(crate) fn page_unpick(id: String) -> Result<(), String> {
    main_thread()?;
    with_page(&id, |kept| kept.page.run(UNPICK, |_| {}));
    Ok(())
}

/// Removes and settles every page belonging to window `label` on the main thread.
fn forget_on_main(label: &str) {
    let gone: Vec<Kept> = PAGES.with_borrow_mut(|pages| {
        pages
            .extract_if(|_, kept| kept.label == label)
            .map(|(_, kept)| kept)
            .collect()
    });
    for kept in &gone {
        kept.teller.settle("the window was closed");
    }
    drop(gone);
}

/// Window `label` closed: its pages go with it.
pub(crate) fn forget(app: &AppHandle, label: &str) {
    if MainThreadMarker::new().is_some() {
        forget_on_main(label);
    } else {
        let label = label.to_owned();
        let _ = app.run_on_main_thread(move || forget_on_main(&label));
    }
}
