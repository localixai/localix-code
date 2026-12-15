//! The agent's hands' commands on a page (TERM-136): the probe's source taken once a run from the
//! page (`page_hands_install`; another source is refused, `takes_probe`), a call of the probe's under an ask (`page_hands`), the probe put into a
//! document that has none and the call made again, and a picture of the page or of an element's
//! box (`page_shot`). Each answers at once; what a call or a picture came to is told later as a
//! `hands` or `shot` event (`teller.rs`), matched by the page and the ask, a reply only when the
//! word it carries back is the load its call was made on (`waits.rs`).

use std::cell::RefCell;
use std::rc::Rc;

use localix_macos::pages::Frame;
use serde_json::Value;

use super::hands::{Called, Outcome, call_script, called_of, install_script, takes_probe};
use super::shot::{Rect, Shooting, area_of, fitted, shot_of, width_for};
use super::{Kept, main_thread, with_page};

thread_local! {
    /// The probe's source, as the page's build made it; none until the page sends it.
    static PROBE: RefCell<Option<Rc<str>>> = const { RefCell::new(None) };
}

/// Takes the probe's source, which every page's hands put into their documents: once a run (each
/// window sends the same; any other is refused).
#[tauri::command]
pub(crate) fn page_hands_install(source: String) -> Result<(), String> {
    main_thread()?;
    PROBE.with_borrow_mut(|probe| {
        if takes_probe(probe.as_deref(), &source)? {
            *probe = Some(Rc::from(source));
        }
        Ok(())
    })
}

/// The probe's call `name` with `args` in page `id`, under `ask`.
#[tauri::command]
pub(crate) fn page_hands(id: String, ask: u64, name: String, args: Value) -> Result<(), String> {
    main_thread()?;
    // Refused before anything waits: no name but the probe's own calls.
    call_script(ask, "", &name, &args)?;
    with_page(&id, |kept| {
        let word = kept.teller.calling(ask);
        let script = call_script(ask, word.as_deref().unwrap_or(""), &name, &args)?;
        call(&id, kept, ask, script, true);
        Ok(())
    })
    .ok_or_else(|| format!("no page {id}"))?
}

/// Runs a call's `script` in `kept`'s page; a document with no probe has one put in first, once.
fn call(id: &str, kept: &Kept, ask: u64, script: String, may_install: bool) {
    let teller = Rc::clone(&kept.teller);
    let id = id.to_owned();
    let again = script.clone();
    kept.page.run(&script, move |answer| {
        if !teller.waits(ask) {
            return;
        }
        let failed = |why: String| teller.answered(ask, Outcome::Error(why));
        match answer.as_deref().map(called_of) {
            Ok(Some(Called::Taken)) => {}
            Ok(Some(Called::Missing)) if may_install => install(&id, ask, again.clone()),
            Ok(Some(Called::Missing)) => {
                failed("the page has no probe: it went on to another document".to_owned());
            }
            Ok(Some(Called::Refused) | None) => failed("the probe refused the call".to_owned()),
            Err(why) => failed(format!("this page cannot be acted in: {why}")),
        }
    });
}

/// Puts the shim and the probe into page `id`'s document, then makes call `script` again.
fn install(id: &str, ask: u64, script: String) {
    let probe = PROBE.with_borrow(Clone::clone);
    with_page(id, |kept| {
        let teller = Rc::clone(&kept.teller);
        let Some(probe) = probe else {
            let why = "the page's hands have no probe to put in".to_owned();
            return teller.answered(ask, Outcome::Error(why));
        };
        let id = id.to_owned();
        kept.page.run(&install_script(&probe), move |answer| {
            if !teller.waits(ask) {
                return;
            }
            match answer {
                Ok(_) => {
                    with_page(&id, |kept| call(&id, kept, ask, script.clone(), false));
                }
                Err(why) => {
                    let why = format!("this page cannot be acted in: {why}");
                    teller.answered(ask, Outcome::Error(why));
                }
            }
        });
    });
}

/// A picture of page `id` under `ask`: of the element's box `rect` (CSS pixels of its viewport),
/// or of all it shows.
#[tauri::command]
pub(crate) fn page_shot(id: String, ask: u64, rect: Option<Rect>) -> Result<(), String> {
    main_thread()?;
    with_page(&id, |kept| {
        let teller = Rc::clone(&kept.teller);
        teller.shooting(ask);
        let area = match area_of(rect, kept.page.zoom(), kept.page.size()) {
            Ok(area) => area,
            Err(why) => return teller.shot(ask, Shooting::Error(why)),
        };
        let width = width_for(area, kept.page.scale());
        let frame = Frame {
            x: area.x,
            y: area.y,
            width: area.width,
            height: area.height,
        };
        let whole = rect.is_none();
        kept.page
            .shoot((!whole).then_some(frame), width, move |drawn| {
                let shooting = drawn.and_then(|snapshot| {
                    let jpeg = fitted(|quality| snapshot.jpeg(quality)).ok_or_else(|| {
                        "the page's picture could not be written as JPEG".to_owned()
                    })?;
                    Ok(shot_of(&jpeg, snapshot.pixels()))
                });
                teller.shot(ask, shooting.map_or_else(Shooting::Error, Shooting::Shot));
            });
    })
    .ok_or_else(|| format!("no page {id}"))
}
