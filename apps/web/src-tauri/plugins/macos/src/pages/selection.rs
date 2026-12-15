//! A page keeps the person's selection when it loses the keyboard, as the system's browser does.
//! WebKit clears a view's selection as the view resigns first responder unless its page is told to
//! keep it, drawn as an inactive one; the person selects on a page and then clicks into the
//! composer, and their selection is read as the message goes (TERM-136), so without this it would
//! always be gone by then. It is told with each document committed: told before the page has its
//! web content process, it does not hold. The call is WebKit's own but outside its public
//! interface, so it is looked up as the app runs: where a system lacks it, a page drops its
//! selection as before and nothing fails.

use std::ffi::{CStr, c_char, c_void};

use objc2::encode::{Encoding, RefEncode};
use objc2::{ClassType, msg_send, sel};
use objc2_web_kit::WKWebView;

/// The C function that sets it on a page (`void (WKPageRef, bool)`).
const SETTER: &CStr = c"WKPageSetMaintainsInactiveSelection";

/// `dlsym`'s handle for every image the process has loaded (`RTLD_DEFAULT` on Apple's systems).
const EVERY_IMAGE: *mut c_void = -2_isize as *mut c_void;

type Setter = unsafe extern "C" fn(page: *const Page, keep: bool);

unsafe extern "C" {
    fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
}

/// WebKit's page behind a view, as its C interface names it (`WKPageRef`).
#[repr(C)]
struct Page {
    _opaque: [u8; 0],
}

// SAFETY: the method returns `WKPageRef`, a pointer to the opaque struct of this name, as its
// encoding in the runtime says (`^{OpaqueWKPage=}`).
unsafe impl RefEncode for Page {
    const ENCODING_REF: Encoding = Encoding::Pointer(&Encoding::Struct("OpaqueWKPage", &[]));
}

/// WebKit's setter, where this system has it.
fn setter() -> Option<Setter> {
    // SAFETY: `dlsym` with the every-image handle and a NUL-terminated name only looks up.
    let found = unsafe { dlsym(EVERY_IMAGE, SETTER.as_ptr()) };
    if found.is_null() {
        return None;
    }
    // SAFETY: the symbol found is WebKit's exported C function of this name, whose signature is
    // `void WKPageSetMaintainsInactiveSelection(WKPageRef, bool)`.
    Some(unsafe { std::mem::transmute::<*mut c_void, Setter>(found) })
}

/// WebKit's setter, where this system has it and its views give their page.
fn offered() -> Option<Setter> {
    setter().filter(|_| WKWebView::class().responds_to(sel!(_pageRefForTransitionToWKWebView)))
}

/// Has the page in view `web` keep its selection when the view loses the keyboard, where this
/// system offers it.
pub(super) fn keep(web: &WKWebView) {
    let Some(set) = offered() else { return };
    // SAFETY: the view's class answers the selector, checked by `offered`; it takes nothing and returns
    // the view's page, owned by the view and alive as long as it is.
    let page: *const Page = unsafe { msg_send![web, _pageRefForTransitionToWKWebView] };
    if page.is_null() {
        return;
    }
    // SAFETY: `page` is the live view's page, the argument the setter takes.
    unsafe { set(page, true) };
}

#[cfg(test)]
mod tests {
    use super::offered;

    #[test]
    fn this_mac_lets_a_page_keep_its_selection() {
        assert!(
            offered().is_some(),
            "WebKit here lacks the call that keeps a page's inactive selection"
        );
    }
}
