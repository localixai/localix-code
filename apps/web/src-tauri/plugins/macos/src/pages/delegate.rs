//! A page's delegate, an object of the app's own class: it decides each navigation the page asks
//! for by the listener's word (a new window never opens: the listener is told its address), refuses
//! a file, puts what the page asks the person (`asks.rs`), and tells the listener what the page
//! did: a load started, changed (WebKit's own observed values: its address, title, loading, Back
//! and Forward), failed, its process ended, or a post of Localix's own scripts, which reach it only
//! from Localix's content world (`pages.rs`). Each
//! document committed is told again to keep the person's selection (`selection.rs`), and what the
//! page asks its server for is told as WebKit says it (`requests.rs`).

use std::cell::RefCell;
use std::ffi::c_void;

use block2::DynBlock;
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, Bool, NSObject, NSObjectProtocol, ProtocolObject};
use objc2::{DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send};
use objc2_foundation::{
    NSArray, NSDictionary, NSError, NSKeyValueObservingOptions,
    NSObjectNSKeyValueObserverRegistration, NSString, NSURL, NSURLAuthenticationChallenge,
    NSURLCredential, NSURLSessionAuthChallengeDisposition, ns_string,
};
use objc2_web_kit::{
    WKFrameInfo, WKNavigation, WKNavigationAction, WKNavigationActionPolicy, WKNavigationDelegate,
    WKNavigationResponse, WKNavigationResponsePolicy, WKOpenPanelParameters, WKScriptMessage,
    WKScriptMessageHandler, WKUIDelegate, WKUserContentController, WKWebView,
    WKWebViewConfiguration, WKWindowFeatures,
};

use super::{Facts, Failure, Heard, Listener, OBSERVED, asks, requests};

/// The delegate's own state: who hears the page.
pub(super) struct Ivars {
    pub(super) listener: Box<dyn Listener>,
    /// The small window the page's script opened (`small.rs`); none most of the time.
    pub(super) small: RefCell<Option<Retained<WKWebView>>>,
}

/// What a page's view says now.
pub(super) fn facts(web: &WKWebView) -> Facts {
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

/// What the file at `url` is called: its address's last part.
fn named(url: &str) -> String {
    let path = url.split(['?', '#']).next().unwrap_or_default();
    path.rsplit('/').next().unwrap_or_default().to_owned()
}

/// WebKit's error as the listener takes it.
fn failure(error: &NSError) -> Failure {
    Failure {
        domain: error.domain().to_string(),
        code: i64::try_from(error.code()).unwrap_or(i64::MIN),
        said: error.localizedDescription().to_string(),
        url: error
            .userInfo()
            .objectForKey(ns_string!("NSErrorFailingURLKey"))
            .and_then(|url| url.downcast::<NSURL>().ok())
            .and_then(|url| url.absoluteString())
            .map(|url| url.to_string()),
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
            if new_window && !download {
                // Where it goes is settled as WebKit asks for its window (`new_window`).
                return decide.call((WKNavigationActionPolicy::Allow,));
            }
            if download {
                let url = address(action);
                let name = named(&url);
                listener.heard(Heard::Download { url, name });
                return decide.call((WKNavigationActionPolicy::Cancel,));
            }
            let policy = if listener.may_load(&address(action)) {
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
            // A file the page cannot show is told, for the person's own browser to take.
            // SAFETY: property reads of the response WebKit hands the delegate.
            let file = unsafe { response.response() };
            let url = file.URL().and_then(|url| url.absoluteString());
            self.ivars().listener.heard(Heard::Download {
                url: url.map(|url| url.to_string()).unwrap_or_default(),
                name: file
                    .suggestedFilename()
                    .map(|name| name.to_string())
                    .unwrap_or_default(),
            });
            decide.call((WKNavigationResponsePolicy::Cancel,));
        }

        #[unsafe(method(webView:didStartProvisionalNavigation:))]
        fn started(&self, web: &WKWebView, _navigation: Option<&WKNavigation>) {
            self.did(web, Some(Heard::Started));
        }

        #[unsafe(method(webView:didCommitNavigation:))]
        fn committed(&self, web: &WKWebView, _navigation: Option<&WKNavigation>) {
            if !self.behind(web) {
                super::selection::keep(web);
            }
            self.did(web, Some(Heard::Committed));
        }

        #[unsafe(method(webView:didFinishNavigation:))]
        fn finished(&self, web: &WKWebView, _navigation: Option<&WKNavigation>) {
            self.did(web, None);
        }

        #[unsafe(method(webView:didFailProvisionalNavigation:withError:))]
        fn failed_early(
            &self,
            web: &WKWebView,
            _navigation: Option<&WKNavigation>,
            error: &NSError,
        ) {
            self.did(web, Some(Heard::Failed(failure(error))));
        }

        #[unsafe(method(webView:didFailNavigation:withError:))]
        fn failed(&self, web: &WKWebView, _navigation: Option<&WKNavigation>, error: &NSError) {
            self.did(web, Some(Heard::Failed(failure(error))));
        }

        #[unsafe(method(webViewWebContentProcessDidTerminate:))]
        fn ended(&self, web: &WKWebView) {
            // The small window's alone: the page under it goes on.
            if self.is_small(web) {
                return self.close_small();
            }
            self.ivars().listener.heard(Heard::Ended);
            self.ivars().listener.heard(Heard::Changed(self.facts(web)));
        }

        #[unsafe(method(webView:didReceiveAuthenticationChallenge:completionHandler:))]
        fn challenged(
            &self,
            web: &WKWebView,
            challenge: &NSURLAuthenticationChallenge,
            done: &DynBlock<dyn Fn(NSURLSessionAuthChallengeDisposition, *mut NSURLCredential)>,
        ) {
            asks::sign_in(web, challenge, done);
        }
    }

    // SAFETY: the method's signature is the protocol's, as the bindings declare it.
    unsafe impl WKUIDelegate for PageDelegate {
        #[unsafe(method_id(webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:))]
        fn new_window(
            &self,
            web: &WKWebView,
            configuration: &WKWebViewConfiguration,
            action: &WKNavigationAction,
            features: &WKWindowFeatures,
        ) -> Option<Retained<WKWebView>> {
            self.window_for(web, configuration, action, features)
        }

        #[unsafe(method(webViewDidClose:))]
        fn closed(&self, web: &WKWebView) {
            if self.is_small(web) {
                self.close_small();
            }
        }

        #[unsafe(method(webView:runJavaScriptAlertPanelWithMessage:initiatedByFrame:completionHandler:))]
        fn alerted(
            &self,
            web: &WKWebView,
            message: &NSString,
            frame: &WKFrameInfo,
            done: &DynBlock<dyn Fn()>,
        ) {
            asks::alert(web, frame, message, done);
        }

        #[unsafe(method(webView:runJavaScriptConfirmPanelWithMessage:initiatedByFrame:completionHandler:))]
        fn confirmed(
            &self,
            web: &WKWebView,
            message: &NSString,
            frame: &WKFrameInfo,
            done: &DynBlock<dyn Fn(Bool)>,
        ) {
            asks::confirm(web, frame, message, done);
        }

        #[unsafe(method(webView:runJavaScriptTextInputPanelWithPrompt:defaultText:initiatedByFrame:completionHandler:))]
        fn prompted(
            &self,
            web: &WKWebView,
            message: &NSString,
            first: Option<&NSString>,
            frame: &WKFrameInfo,
            done: &DynBlock<dyn Fn(*mut NSString)>,
        ) {
            asks::prompt(web, frame, message, first, done);
        }

        #[unsafe(method(webView:runOpenPanelWithParameters:initiatedByFrame:completionHandler:))]
        fn files(
            &self,
            web: &WKWebView,
            wanted: &WKOpenPanelParameters,
            _frame: &WKFrameInfo,
            done: &DynBlock<dyn Fn(*mut NSArray<NSURL>)>,
        ) {
            asks::files(web, wanted, done);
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

    // The view's resource load delegate, whose methods WebKit looks up by name (`requests.rs`).
    impl PageDelegate {
        #[unsafe(method(webView:resourceLoad:didSendRequest:))]
        fn asked(&self, web: &WKWebView, load: Option<&AnyObject>, request: Option<&AnyObject>) {
            if !self.behind(web)
                && let Some(heard) = requests::sent(load, request)
            {
                self.ivars().listener.heard(heard);
            }
        }

        #[unsafe(method(webView:resourceLoad:didCompleteWithError:response:))]
        fn answered(
            &self,
            _web: &WKWebView,
            load: Option<&AnyObject>,
            _error: Option<&AnyObject>,
            _response: Option<&AnyObject>,
        ) {
            if let Some(heard) = requests::ended(load) {
                self.ivars().listener.heard(heard);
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
                self.did(web, None);
            }
        }
    }
);

impl PageDelegate {
    /// The view for a window the page asks for: a small one of its script's own (`small.rs`), one at
    /// a time; any other is a page tab the listener asks the ui for, and none of WebKit's.
    fn window_for(
        &self,
        web: &WKWebView,
        configuration: &WKWebViewConfiguration,
        action: &WKNavigationAction,
        features: &WKWindowFeatures,
    ) -> Option<Retained<WKWebView>> {
        let listener = &self.ivars().listener;
        let url = address(action);
        // SAFETY: property reads of the features WebKit hands the delegate, on the main thread.
        let sized = unsafe { features.width().is_some() || features.height().is_some() };
        if sized && self.small().is_none() && (url.is_empty() || listener.may_load(&url)) {
            return self.open_small(web, configuration);
        }
        listener.heard(Heard::Window { url });
        None
    }

    /// Tells what `web` did, when a word says it, and what it says now; nothing of the page under a
    /// small window.
    fn did(&self, web: &WKWebView, first: Option<Heard>) {
        if self.behind(web) {
            return;
        }
        let listener = &self.ivars().listener;
        if let Some(first) = first {
            listener.heard(first);
        }
        listener.heard(Heard::Changed(self.facts(web)));
    }

    /// Hears `web`, a page's view or its small window's, until `leave`.
    pub(super) fn follow(&self, web: &WKWebView) {
        // SAFETY: WebKit's documented set-up of a live view, on the main thread; what is observed
        // is let go in `leave`, which each view is given before it goes.
        unsafe {
            web.setNavigationDelegate(Some(ProtocolObject::from_ref(self)));
            web.setUIDelegate(Some(ProtocolObject::from_ref(self)));
            for path in OBSERVED {
                web.addObserver_forKeyPath_options_context(
                    self,
                    &NSString::from_str(path),
                    NSKeyValueObservingOptions::New,
                    std::ptr::null_mut::<c_void>(),
                );
            }
        }
        requests::tell(web, Some(self));
    }

    /// Hears `web` no more, and stops its load: it is about to go.
    pub(super) fn leave(&self, web: &WKWebView) {
        // SAFETY: what `follow` set and observed is taken back, on the main thread.
        unsafe {
            for path in OBSERVED {
                web.removeObserver_forKeyPath(self, &NSString::from_str(path));
            }
            web.stopLoading();
            web.setNavigationDelegate(None);
            web.setUIDelegate(None);
        }
        requests::tell(web, None);
    }

    pub(super) fn new(main: MainThreadMarker, listener: Box<dyn Listener>) -> Retained<Self> {
        let this = Self::alloc(main).set_ivars(Ivars {
            listener,
            small: RefCell::new(None),
        });
        // SAFETY: `init` is NSObject's designated initializer, called once on a fresh allocation.
        unsafe { msg_send![super(this), init] }
    }
}
