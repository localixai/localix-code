//! The small window a page's script opens (`window.open` with a size, as a site's sign-in does): a
//! view of WebKit's over the page in its own place, made with the configuration WebKit hands over,
//! so it is held to the page's rules and tied to the page as the web ties them, and the sign-in
//! comes back to it. While it stands it is the page: what is told, asked and acted on is its own.
//! It goes as it closes itself, by Back once it has nowhere to go back to, or with the page. One at
//! a time; a window of any other kind is a page tab of the ui's.

use std::ffi::c_void;

use objc2::MainThreadOnly;
use objc2::rc::Retained;
use objc2::runtime::ProtocolObject;
use objc2_app_kit::NSAutoresizingMaskOptions;
use objc2_foundation::{
    NSKeyValueObservingOptions, NSObjectNSKeyValueObserverRegistration, NSString,
};
use objc2_web_kit::{WKWebView, WKWebViewConfiguration};

use super::delegate::{PageDelegate, facts};
use super::{Facts, Heard, OBSERVED};
use objc2::DefinedClass;

impl PageDelegate {
    /// The small window, while there is one.
    pub(super) fn small(&self) -> Option<Retained<WKWebView>> {
        self.ivars().small.borrow().clone()
    }

    /// Whether `web` is the small window.
    pub(super) fn is_small(&self, web: &WKWebView) -> bool {
        self.small()
            .is_some_and(|small| std::ptr::eq(Retained::as_ptr(&small), web))
    }

    /// Whether `web` is the page under a small window: what it does then is not told.
    pub(super) fn behind(&self, web: &WKWebView) -> bool {
        self.small().is_some() && !self.is_small(web)
    }

    /// What `web` says now; a small window can always be gone back from, to its page.
    pub(super) fn facts(&self, web: &WKWebView) -> Facts {
        let told = facts(web);
        Facts {
            back: told.back || self.is_small(web),
            ..told
        }
    }

    /// Opens the small window over `page`, with the configuration WebKit hands over for it.
    pub(super) fn open_small(
        &self,
        page: &WKWebView,
        configuration: &WKWebViewConfiguration,
    ) -> Option<Retained<WKWebView>> {
        // SAFETY: a property read of the page's view, on the main thread.
        let slot = unsafe { page.superview() }?;
        // SAFETY: WebKit's documented set-up of the view it asked for, with its own configuration,
        // on the main thread; what is observed is let go in `let_go`.
        let small = unsafe {
            let small = WKWebView::initWithFrame_configuration(
                WKWebView::alloc(page.mtm()),
                page.frame(),
                configuration,
            );
            small.setPageZoom(page.pageZoom());
            small.setNavigationDelegate(Some(ProtocolObject::from_ref(self)));
            small.setUIDelegate(Some(ProtocolObject::from_ref(self)));
            for path in OBSERVED {
                small.addObserver_forKeyPath_options_context(
                    self,
                    &NSString::from_str(path),
                    NSKeyValueObservingOptions::New,
                    std::ptr::null_mut::<c_void>(),
                );
            }
            small
        };
        small.setAutoresizingMask(
            NSAutoresizingMaskOptions::ViewWidthSizable
                | NSAutoresizingMaskOptions::ViewHeightSizable,
        );
        slot.addSubview(&small);
        *self.ivars().small.borrow_mut() = Some(small.clone());
        Some(small)
    }

    /// The small window goes, and the page under it is told as it is now.
    pub(super) fn close_small(&self) {
        let Some(page) = self.let_go() else {
            return;
        };
        let listener = &self.ivars().listener;
        listener.heard(Heard::Started);
        listener.heard(Heard::Committed);
        listener.heard(Heard::Changed(self.facts(&page)));
    }

    /// Takes the small window away, telling nothing; the page it stood over.
    pub(super) fn let_go(&self) -> Option<Retained<WKWebView>> {
        let small = self.ivars().small.borrow_mut().take()?;
        // SAFETY: a property read of the small window's view, on the main thread.
        let slot = unsafe { small.superview() };
        // SAFETY: what `open_small` set and observed is taken back, on the main thread.
        unsafe {
            for path in OBSERVED {
                small.removeObserver_forKeyPath(self, &NSString::from_str(path));
            }
            small.stopLoading();
            small.setNavigationDelegate(None);
            small.setUIDelegate(None);
        }
        small.removeFromSuperview();
        // The page is the slot's first view, there before any small window.
        let views = slot?.subviews();
        (views.count() > 0)
            .then(|| views.objectAtIndex(0))
            .and_then(|view| view.downcast::<WKWebView>().ok())
    }
}
