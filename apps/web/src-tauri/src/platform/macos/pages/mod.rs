//! The in-app browser on macOS (TERM-136): web pages inside the window, as the ui asks them of a
//! platform (`packages/ui/src/web/web-pages.ts`, `WebPages`; `apps/web/src/host/platform/
//! tauri-pages.ts` on the page's side). Each page is a WebKit view of its own laid over the
//! window's page as a sibling of the app's web view (`localix_macos::pages`, where the native
//! calls are), never a child webview of Tauri's. A page reaches nothing of the app: no bridge, a
//! data store of its own, Localix's scripts only in Localix's content world. Here, with no
//! `unsafe`: the commands, the pages kept by id on the main thread with their windows, where each
//! is placed (`geometry.rs`), what it may load (`policy.rs`), its state (`state.rs`), find and
//! pick (`scripts.rs`), the agent's hands and pictures (`hands_commands.rs`, `hands.rs`,
//! `shot.rs`, `waits.rs`) and what it tells its window (`teller.rs`). Commands without `async` run
//! on the main thread, where AppKit and WebKit are reached.

mod epoch;
mod evidence;
mod geometry;
mod hands;
pub(crate) mod hands_commands;
mod policy;
mod scripts;
mod shot;
mod state;
mod teller;
mod waits;

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use localix_macos::pages::{Frame, Page, Shown, Step};
use objc2::MainThreadMarker;
use serde::Deserialize;
use tauri::{Manager, WebviewWindow};

use geometry::{Host, Rect, fitted, slot_frame};
use scripts::{FindAsk, find_call, found_of, pick_call};
use state::Unloaded;
use teller::{Heeded, Teller};

/// The most pages one app keeps at once: past it a new one is refused, never an old one closed.
const MOST_PAGES: usize = 64;

/// A page, its teller, its window and where the ui last placed it.
struct Kept {
    page: Page,
    teller: Rc<Teller>,
    label: String,
    place: Option<Rect>,
    revision: u64,
    size: Option<(f64, f64)>,
}

thread_local! {
    /// The pages by id, on the main thread alone, as their views are.
    static PAGES: RefCell<HashMap<String, Kept>> = RefCell::new(HashMap::new());
}

/// The ui's place (`PagePlace`).
#[derive(Debug, Clone, Copy, Deserialize)]
pub(crate) struct Place {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    revision: u64,
}

/// A size of a page's own (`PageSize`).
#[derive(Debug, Clone, Copy, Deserialize)]
pub(crate) struct Size {
    width: f64,
    height: f64,
}

/// Where `page_go` goes: a step, or an address typed.
#[derive(Debug, Clone, Deserialize)]
#[serde(untagged)]
pub(crate) enum Going {
    Step(Named),
    Address { url: String },
}

/// A step by its name.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Named {
    Back,
    Forward,
    Reload,
    Stop,
}

fn main_thread() -> Result<MainThreadMarker, String> {
    MainThreadMarker::new().ok_or_else(|| "pages are reached on the main thread only".to_owned())
}

/// `work` on page `id`; nothing when there is none (closed meanwhile).
fn with_page<T>(id: &str, work: impl FnOnce(&mut Kept) -> T) -> Option<T> {
    PAGES.with_borrow_mut(|pages| pages.get_mut(id).map(work))
}

/// Lays `kept` where the ui last placed it, at its size, or hides it.
fn lay(kept: &Kept) {
    let shown = kept.place.zip(kept.page.host()).map(|(place, host)| {
        let host = Host {
            frame: rect_of(host.frame),
            flipped: host.flipped,
            zoom: host.zoom,
        };
        let slot = slot_frame(host, place);
        let (view, layout) = fitted(slot, kept.size);
        let zoom = if layout.0 > 0.0 {
            view.width / layout.0
        } else {
            1.0
        };
        Shown {
            slot: frame_of(slot),
            view: frame_of(view),
            zoom,
        }
    });
    kept.page.show(shown);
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

/// Lays page `id` over `place`, or hides it; a place older than the last one is dropped.
#[tauri::command]
pub(crate) fn page_place(id: String, place: Option<Place>) -> Result<(), String> {
    main_thread()?;
    with_page(&id, |kept| {
        if let Some(place) = place {
            if place.revision < kept.revision {
                return;
            }
            kept.revision = place.revision;
        }
        kept.place = place.map(|place| Rect {
            x: place.x,
            y: place.y,
            width: place.width,
            height: place.height,
        });
        lay(kept);
    });
    Ok(())
}

/// Back, Forward, Reload, Stop, or an address typed, in page `id`.
#[tauri::command]
pub(crate) fn page_go(id: String, to: Going) -> Result<(), String> {
    main_thread()?;
    with_page(&id, |kept| match to {
        Going::Address { url } => load(kept, &url),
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
        kept.page.run(&pick_call(ask), move |answer| {
            // A pick that could not start ends at once, as given up.
            if answer.is_err() {
                teller.picked(ask, None);
            }
        });
    })
    .ok_or_else(|| format!("no page {id}"))
}

/// Window `label` closed: its pages go with it.
pub(crate) fn forget(label: &str) {
    if MainThreadMarker::new().is_none() {
        return;
    }
    let gone: Vec<Kept> = PAGES.with_borrow_mut(|pages| {
        let ids: Vec<String> = pages
            .iter()
            .filter(|(_, kept)| kept.label == label)
            .map(|(id, _)| id.clone())
            .collect();
        ids.iter().filter_map(|id| pages.remove(id)).collect()
    });
    for kept in &gone {
        kept.teller.settle("the window was closed");
    }
    drop(gone);
}
