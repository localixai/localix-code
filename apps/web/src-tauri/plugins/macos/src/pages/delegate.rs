//! A page's delegate, an object of the app's own class: it decides each navigation the page asks
//! for by the listener's word (a new window never opens: the listener is told its address), refuses
//! a download, and tells the listener what the page did: a load started, changed (WebKit's own
//! observed values: its address, title, loading, Back and Forward), failed, or a post of
//! Localix's own scripts, which reach it only from Localix's content world (`pages.rs`). Each
//! document committed is told again to keep the person's selection (`selection.rs`).

use std::ffi::c_void;

use block2::DynBlock;
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObject, NSObjectProtocol};
use objc2::{DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send};
use objc2_foundation::{NSDictionary, NSError, NSString};
use objc2_web_kit::{
    WKNavigation, WKNavigationAction, WKNavigationActionPolicy, WKNavigationDelegate,
    WKNavigationResponse, WKNavigationResponsePolicy, WKScriptMessage, WKScriptMessageHandler,
    WKUIDelegate, WKUserContentController, WKWebView, WKWebViewConfiguration, WKWindowFeatures,
};

use super::{Facts, Failure, Heard, Listener};

/// The delegate's own state: who hears the page.
pub(super) struct Ivars {
    pub(super) listener: Box<dyn Listener>,
}

/// What a page's view says now.
fn facts(web: &WKWebView) -> Facts {
    // SAFETY: each is a property read of a live view on the main thread, where this runs.
    unsafe {
        Facts {
            url: web
                .URL()
                .and_then(|url| url.absoluteString())
                .map(|url| url.to_string())
                .unwrap_or_default(),
            title: web
                .title()
                .map(|title| title.to_string())
                .unwrap_or_default(),
            loading: web.isLoading(),
            back: web.canGoBack(),
            forward: web.canGoForward(),
        }
    }
}

/// The address a navigation asks for.
fn address(action: &WKNavigationAction) -> String {
    // SAFETY: property reads of the action WebKit hands the delegate, on the main thread.
    unsafe { action.request().URL() }
        .and_then(|url| url.absoluteString())
        .map(|url| url.to_string())
        .unwrap_or_default()
}

/// WebKit's error as the listener takes it.
fn failure(error: &NSError) -> Failure {
    Failure {
        domain: error.domain().to_string(),
        code: i64::try_from(error.code()).unwrap_or(i64::MIN),
        said: error.localizedDescription().to_string(),
    }
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and `PageDelegate` implements no `Drop`.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "LocalixCodePageDelegate"]
    #[ivars = Ivars]
    pub(super) struct PageDelegate;

    // SAFETY: NSObjectProtocol has no safety requirements.
    unsafe impl NSObjectProtocol for PageDelegate {}

    // SAFETY: each method's signature is the protocol's, as the bindings declare it.
    unsafe impl WKNavigationDelegate for PageDelegate {
        #[unsafe(method(webView:decidePolicyForNavigationAction:decisionHandler:))]
        fn decide_action(
            &self,
            _web: &WKWebView,
            action: &WKNavigationAction,
            decide: &DynBlock<dyn Fn(WKNavigationActionPolicy)>,
        ) {
            // SAFETY: property reads of the action WebKit hands the delegate.
            let (new_window, download) = unsafe {
                (
                    action.targetFrame().is_none(),
                    action.shouldPerformDownload(),
                )
            };
            let listener = &self.ivars().listener;
            if download {
                listener.heard(Heard::Download);
                return decide.call((WKNavigationActionPolicy::Cancel,));
            }
            let may = listener.may_load(&address(action), new_window);
            let policy = if may && !new_window {
                WKNavigationActionPolicy::Allow
            } else {
                WKNavigationActionPolicy::Cancel
            };
            decide.call((policy,));
        }

        #[unsafe(method(webView:decidePolicyForNavigationResponse:decisionHandler:))]
        fn decide_response(
            &self,
            _web: &WKWebView,
            response: &WKNavigationResponse,
            decide: &DynBlock<dyn Fn(WKNavigationResponsePolicy)>,
        ) {
            // SAFETY: property reads of the response WebKit hands the delegate.
            let shown = unsafe { !response.isForMainFrame() || response.canShowMIMEType() };
            if shown {
                return decide.call((WKNavigationResponsePolicy::Allow,));
            }
            // A file the page cannot show is a download, which pages do not do.
            self.ivars().listener.heard(Heard::Download);
            decide.call((WKNavigationResponsePolicy::Cancel,));
        }

        #[unsafe(method(webView:didStartProvisionalNavigation:))]
        fn started(&self, web: &WKWebView, _navigation: Option<&WKNavigation>) {
            self.ivars().listener.heard(Heard::Started);
            self.ivars().listener.heard(Heard::Changed(facts(web)));
        }

        #[unsafe(method(webView:didCommitNavigation:))]
        fn committed(&self, web: &WKWebView, _navigation: Option<&WKNavigation>) {
            super::selection::keep(web);
            self.ivars().listener.heard(Heard::Committed);
            self.ivars().listener.heard(Heard::Changed(facts(web)));
        }

        #[unsafe(method(webView:didFinishNavigation:))]
        fn finished(&self, web: &WKWebView, _navigation: Option<&WKNavigation>) {
            self.ivars().listener.heard(Heard::Changed(facts(web)));
        }

        #[unsafe(method(webView:didFailProvisionalNavigation:withError:))]
        fn failed_early(
            &self,
            web: &WKWebView,
            _navigation: Option<&WKNavigation>,
            error: &NSError,
        ) {
            self.ivars().listener.heard(Heard::Failed(failure(error)));
            self.ivars().listener.heard(Heard::Changed(facts(web)));
        }

        #[unsafe(method(webView:didFailNavigation:withError:))]
        fn failed(&self, web: &WKWebView, _navigation: Option<&WKNavigation>, error: &NSError) {
            self.ivars().listener.heard(Heard::Failed(failure(error)));
            self.ivars().listener.heard(Heard::Changed(facts(web)));
        }

        #[unsafe(method(webViewWebContentProcessDidTerminate:))]
        fn ended(&self, web: &WKWebView) {
            let ended = Failure {
                domain: "LocalixPages".to_owned(),
                code: 1,
                said: "The page stopped working. Reload loads it again".to_owned(),
            };
            self.ivars().listener.heard(Heard::Failed(ended));
            self.ivars().listener.heard(Heard::Changed(facts(web)));
        }
    }

    // SAFETY: the method's signature is the protocol's, as the bindings declare it.
    unsafe impl WKUIDelegate for PageDelegate {
        #[unsafe(method_id(webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:))]
        fn new_window(
            &self,
            _web: &WKWebView,
            _configuration: &WKWebViewConfiguration,
            action: &WKNavigationAction,
            _features: &WKWindowFeatures,
        ) -> Option<Retained<WKWebView>> {
            // `window.open`: the listener asks the ui for a page tab; no window of WebKit's.
            self.ivars().listener.may_load(&address(action), true);
            None
        }
    }

    // SAFETY: the method's signature is the protocol's, as the bindings declare it.
    unsafe impl WKScriptMessageHandler for PageDelegate {
        #[unsafe(method(userContentController:didReceiveScriptMessage:))]
        fn posted(&self, _controller: &WKUserContentController, message: &WKScriptMessage) {
            // SAFETY: a property read of the message WebKit hands the handler.
            let body = unsafe { message.body() };
            if let Some(text) = body.downcast_ref::<NSString>() {
                self.ivars().listener.heard(Heard::Posted(text.to_string()));
            }
        }
    }

    /// WebKit's observed values of the page's view changed (`pages.rs`, `OBSERVED`).
    impl PageDelegate {
        #[unsafe(method(observeValueForKeyPath:ofObject:change:context:))]
        fn observed(
            &self,
            _path: Option<&NSString>,
            object: Option<&AnyObject>,
            _change: Option<&NSDictionary<NSString, AnyObject>>,
            _context: *mut c_void,
        ) {
            if let Some(web) = object.and_then(|object| object.downcast_ref::<WKWebView>()) {
                self.ivars().listener.heard(Heard::Changed(facts(web)));
            }
        }
    }
);

impl PageDelegate {
    pub(super) fn new(main: MainThreadMarker, listener: Box<dyn Listener>) -> Retained<Self> {
        let this = Self::alloc(main).set_ivars(Ivars { listener });
        // SAFETY: `init` is NSObject's designated initializer, called once on a fresh allocation.
        unsafe { msg_send![super(this), init] }
    }
}
