//! What a page asks its server for, heard from WebKit and not from the page: nothing is put into
//! the page, so no script of it can tell. A view says each request it sends and each that ends to
//! its resource load delegate, the page's own (`delegate.rs`); of them the fetches and the XHRs
//! are told on, whose answers a page draws. The call is WebKit's own but outside its public
//! interface, so it is looked up as the app runs: where a system lacks it nothing is told, and
//! nothing fails. What WebKit says of a load is read as carefully: a value it lacks, or that is of
//! another kind, leaves the request untold.

use std::cell::Cell;
use std::time::Duration;

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, Sel};
use objc2::{ClassType, MainThreadMarker, msg_send, sel};
use objc2_foundation::{NSNumber, NSString, NSTimer, NSURLRequest};
use objc2_web_kit::WKWebView;

use super::Heard;
use super::delegate::PageDelegate;

/// WebKit's numbers for a script's fetch and XHR (`_WKResourceLoadInfoResourceType`).
const FETCH: i64 = 5;
const XHR: i64 = 12;

/// Whether this system's views tell their requests.
fn offered() -> bool {
    WKWebView::class().responds_to(sel!(_setResourceLoadDelegate:))
}

/// Has `delegate` hear what the page in view `web` asks for, or nobody any more. The view does not
/// keep it alive: its page does.
pub(super) fn tell(web: &WKWebView, delegate: Option<&PageDelegate>) {
    if offered() {
        // SAFETY: the view's class answers the selector, checked just before: a property's setter
        // that takes an object or nil and returns nothing, on the main thread.
        let () = unsafe { msg_send![web, _setResourceLoadDelegate: delegate] };
    }
}

/// The number WebKit's `load` holds under `name`; none when it has none.
fn number(load: &AnyObject, name: Sel, key: &str) -> Option<i64> {
    if !load.class().responds_to(name) {
        return None;
    }
    // SAFETY: the load answers the getter the key names, checked just before, so the look-up
    // finds it and raises nothing; it returns an object or nil.
    let value: Option<Retained<AnyObject>> =
        unsafe { msg_send![load, valueForKey: &*NSString::from_str(key)] };
    Some(value?.downcast_ref::<NSNumber>()?.as_i64())
}

/// The load's own number, the same at its start and its end, when a script asked for it.
fn asked_by_script(load: &AnyObject) -> Option<u64> {
    let kind = number(load, sel!(resourceType), "resourceType")?;
    let id = number(load, sel!(resourceLoadID), "resourceLoadID")?;
    matches!(kind, FETCH | XHR).then_some(id.cast_unsigned())
}

/// The page sent `request` for `load`: what is told of it.
pub(super) fn sent(load: Option<&AnyObject>, request: Option<&AnyObject>) -> Option<Heard> {
    let load = asked_by_script(load?)?;
    let request = request?.downcast_ref::<NSURLRequest>()?;
    let method = request.HTTPMethod().map(|method| method.to_string());
    Some(Heard::Asked {
        load,
        method: method.unwrap_or_default(),
        url: request.URL()?.absoluteString()?.to_string(),
    })
}

/// The page's `load` ended, answered or not: what is told of it.
pub(super) fn ended(load: Option<&AnyObject>) -> Option<Heard> {
    asked_by_script(load?).map(|load| Heard::Answered { load })
}

/// Does `work` once, after `wait`, on the main thread.
pub fn after(_main: MainThreadMarker, wait: Duration, work: impl FnOnce() + 'static) {
    let work = Cell::new(Some(work));
    let block = RcBlock::new(move |_timer| {
        if let Some(work) = work.take() {
            work();
        }
    });
    // SAFETY: the timer fires on the run loop it is made on, this thread's, so the block never
    // leaves the main thread; it fires once, and the run loop keeps it until then.
    unsafe {
        NSTimer::scheduledTimerWithTimeInterval_repeats_block(wait.as_secs_f64(), false, &block)
    };
}

#[cfg(test)]
mod tests {
    use super::offered;

    #[test]
    fn this_mac_tells_what_a_page_asks_its_server_for() {
        assert!(
            offered(),
            "WebKit here lacks the call that tells a view's requests"
        );
    }
}
