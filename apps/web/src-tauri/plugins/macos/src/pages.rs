//! The in-app browser's pages on macOS (TERM-136): each a WebKit view of its own, inside a plain
//! view the app lays over the window's page as a sibling of the app's own web view (never a child
//! of it, and never a Tauri webview, which would make the window no `WebviewWindow` any more).
//!
//! A page is a stranger's, so it reaches nothing of the app: no Tauri bridge (the view is WebKit's
//! own, made here), its cookies and storage in a website data store of its own, apart from
//! Safari's and from the app's web view (a persistent store by identifier on macOS 14 and later,
//! else a store that keeps nothing), and Localix's own scripts only in a content world of their
//! own, the one world whose message handler is registered, so no script of the page can post to
//! it. Its delegate (`delegate.rs`) asks the listener before each navigation and tells it what the
//! page does. It keeps the person's selection when it loses the keyboard (`selection.rs`), and says
//! what it asks its server for (`requests.rs`). The pointer is followed by the view it is on alone
//! (`pointer.rs`). Every call is on the main thread, as AppKit and
//! WebKit ask.

mod asks;
mod delegate;
mod pointer;
mod requests;
mod selection;
mod shot;
mod slot;
mod small;

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObjectProtocol, ProtocolObject};
use objc2::{AnyThread, ClassType, MainThreadMarker, MainThreadOnly, sel};
use objc2_app_kit::{NSApplication, NSView};
use objc2_core_foundation::{CGPoint, CGRect, CGSize};
use objc2_foundation::{NSError, NSString, NSURL, NSURLRequest, NSUUID};
use objc2_web_kit::{WKContentWorld, WKWebView, WKWebViewConfiguration, WKWebsiteDataStore};

use delegate::PageDelegate;

pub use requests::after;
pub use shot::Snapshot;
use slot::PageSlot;
pub use slot::{Cut, Over};

/// What a page's view says now.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Facts {
    /// Its address.
    pub url: String,
    /// Its title.
    pub title: String,
    /// Whether a load runs.
    pub loading: bool,
    /// Whether Back goes anywhere.
    pub back: bool,
    /// Whether Forward goes anywhere.
    pub forward: bool,
}

/// WebKit's error at a load that ended without the page.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Failure {
    /// The error's domain.
    pub domain: String,
    /// Its code there.
    pub code: i64,
    /// WebKit's own words for it.
    pub said: String,
    /// The address it was at, where the error says one.
    pub url: Option<String>,
}

/// What a page tells the app.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Heard {
    /// A load started: what failed before is past.
    Started,
    /// A navigation committed: the page shows another load of its document (a reload too).
    Committed,
    /// Its address, title, loading, Back or Forward changed.
    Changed(Facts),
    /// A load ended without the page.
    Failed(Failure),
    /// The page's own process ended: it shows nothing until it is loaded again.
    Ended,
    /// It asked for a window of its own at this address, which never opens (the listener may ask
    /// for a page tab instead).
    Window {
        /// Where to.
        url: String,
    },
    /// It came to a file, which is not taken here: its address and its name.
    Download {
        /// Where the file is.
        url: String,
        /// What it is called; empty when nothing said.
        name: String,
    },
    /// A script of the page asked a server for something, by a fetch or an XHR; never told where
    /// the system does not say it.
    Asked {
        /// The request's own number, which `Answered` names it by.
        load: u64,
        /// Its method.
        method: String,
        /// Where to.
        url: String,
    },
    /// A request told by `Asked` ended, answered or not.
    Answered {
        /// The request's number.
        load: u64,
    },
    /// One of Localix's own scripts posted this, from Localix's content world.
    Posted(String),
}

/// Who hears a page, on the main thread.
pub trait Listener {
    /// Whether the page may load `url`.
    fn may_load(&self, url: &str) -> bool;
    /// What the page did.
    fn heard(&self, heard: Heard);
}

/// A rectangle in points.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Frame {
    /// Its left.
    pub x: f64,
    /// Its bottom, or its top in a flipped view.
    pub y: f64,
    /// Its width.
    pub width: f64,
    /// Its height.
    pub height: f64,
}

/// The app's own web view, which a page's place is measured from.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Host {
    /// Its frame in the window's content view.
    pub frame: Frame,
    /// Whether the content view's origin is its top-left.
    pub flipped: bool,
    /// Its zoom: points per CSS pixel.
    pub zoom: f64,
}

/// Where a page shows: its slot in the content view, the web view in the slot, and its zoom.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Shown {
    /// The slot's frame in the window's content view.
    pub slot: Frame,
    /// The page's view inside the slot.
    pub view: Frame,
    /// The page's zoom: below 1 lays it out wider than it is drawn.
    pub zoom: f64,
}

/// The pages' data store's identifier: one store for every page, apart from the app's own.
const STORE: &str = "6C0F4A52-8C3B-4E8D-9D7A-1C9E5B2F7A31";
/// What the pages' view adds to its name (`User-Agent`), as Safari does.
const BROWSER: &str = "Version/18.0 Safari/605.1.15";
/// Localix's content world's name, and its message handler's.
const WORLD: &str = "localix";
const HANDLER: &str = "localixPages";
/// The view's values whose change is told: as the ui's `PageState` reads them.
const OBSERVED: [&str; 5] = ["URL", "title", "loading", "canGoBack", "canGoForward"];
/// The size a page is laid out at until the ui places it: an agent's page in a session nobody
/// looks at has a viewport as a laptop's window would, so what it reads and acts on is laid out.
const RESTING: Frame = Frame {
    x: 0.0,
    y: 0.0,
    width: 1280.0,
    height: 800.0,
};

const fn rect(frame: Frame) -> CGRect {
    CGRect {
        origin: CGPoint {
            x: frame.x,
            y: frame.y,
        },
        size: CGSize {
            width: frame.width,
            height: frame.height,
        },
    }
}

/// Whether the pages keep what they store across launches: a store by identifier, which macOS
/// has from 14 on; else one that keeps nothing.
pub fn keeps_storage() -> bool {
    WKWebsiteDataStore::class()
        .metaclass()
        .responds_to(sel!(dataStoreForIdentifier:))
}

/// The pages' data store.
fn store(main: MainThreadMarker) -> Retained<WKWebsiteDataStore> {
    let id = NSUUID::initWithUUIDString(NSUUID::alloc(), &NSString::from_str(STORE));
    match id {
        // SAFETY: the class answers the selector (asked just before), the identifier is no nil
        // UUID, and this is the main thread.
        Some(id) if keeps_storage() => unsafe {
            WKWebsiteDataStore::dataStoreForIdentifier(&id, main)
        },
        // SAFETY: a class method WebKit has on every macOS, on the main thread.
        _ => unsafe { WKWebsiteDataStore::nonPersistentDataStore(main) },
    }
}

/// One page: the slot laid over the window's page, its WebKit view and its delegate.
pub struct Page {
    slot: Retained<PageSlot>,
    web: Retained<WKWebView>,
    delegate: Retained<PageDelegate>,
    world: Retained<WKContentWorld>,
}

impl Page {
    /// A page in the window at `window` (its `NSWindow`'s address), hidden until shown; none when
    /// no window of the app is there.
    pub fn open(
        main: MainThreadMarker,
        window: usize,
        listener: Box<dyn Listener>,
    ) -> Option<Self> {
        let windows = NSApplication::sharedApplication(main).windows();
        let window = (0..windows.count())
            .map(|at| windows.objectAtIndex(at))
            .find(|one| Retained::as_ptr(one) as usize == window)?;
        let content = window.contentView()?;
        let delegate = PageDelegate::new(main, listener);
        let name = NSString::from_str(WORLD);
        // SAFETY: each call is WebKit's documented set-up of a view, on the main thread, with
        // objects made here; the handler is registered in Localix's world alone.
        let (web, world) = unsafe {
            let world = WKContentWorld::worldWithName(&name, main);
            let configuration = WKWebViewConfiguration::new(main);
            configuration.setWebsiteDataStore(&store(main));
            // Named as the system's own browser is: sites that read the name give a bare WebKit
            // view their oldest page, or refuse to sign in there.
            configuration.setApplicationNameForUserAgent(Some(&NSString::from_str(BROWSER)));
            let preferences = configuration.preferences();
            if preferences.respondsToSelector(sel!(setElementFullscreenEnabled:)) {
                preferences.setElementFullscreenEnabled(true);
            }
            configuration
                .userContentController()
                .addScriptMessageHandler_contentWorld_name(
                    ProtocolObject::from_ref(&*delegate),
                    &world,
                    &NSString::from_str(HANDLER),
                );
            let web = WKWebView::initWithFrame_configuration(
                WKWebView::alloc(main),
                rect(RESTING),
                &configuration,
            );
            web.setAllowsBackForwardNavigationGestures(true);
            (web, world)
        };
        delegate.follow(&web);
        let slot = PageSlot::new(main);
        slot.setHidden(true);
        slot.addSubview(&web);
        // Over the app's own web view, its sibling: added last, drawn on top.
        content.addSubview(&slot);
        pointer::watch();
        Some(Self {
            slot,
            web,
            delegate,
            world,
        })
    }

    /// The app's own web view, and the content view it stands in: the content view's first
    /// WebKit view, a page's being inside a slot of its own.
    fn app_view(&self) -> Option<(Retained<NSView>, Retained<WKWebView>)> {
        // SAFETY: a property read of the slot, on the main thread.
        let content = unsafe { self.slot.superview() }?;
        let views = content.subviews();
        let app = (0..views.count())
            .map(|at| views.objectAtIndex(at))
            .find_map(|view| view.downcast::<WKWebView>().ok())?;
        Some((content, app))
    }

    /// The app's own web view the page's place is measured from.
    pub fn host(&self) -> Option<Host> {
        let (content, app) = self.app_view()?;
        let frame = app.frame();
        // SAFETY: a property read of the app's web view, on the main thread.
        let zoom = unsafe { app.pageZoom() };
        Some(Host {
            frame: Frame {
                x: frame.origin.x,
                y: frame.origin.y,
                width: frame.size.width,
                height: frame.size.height,
            },
            flipped: content.isFlipped(),
            zoom,
        })
    }

    /// Shows the page where `shown` says, with what the ui has over it, or hides it; it keeps
    /// loading and running hidden.
    pub fn show(&self, shown: Option<Shown>, over: &Over) {
        let Some(shown) = shown else {
            self.give_back_keys();
            return self.slot.setHidden(true);
        };
        self.slot.setFrame(rect(shown.slot));
        for view in [Some(self.web.clone()), self.delegate.small()]
            .into_iter()
            .flatten()
        {
            view.setFrame(rect(shown.view));
            // SAFETY: a property write of the page's view, on the main thread.
            unsafe { view.setPageZoom(shown.zoom) };
        }
        if self.slot.leave(over) {
            self.give_back_keys();
        }
        self.slot.setHidden(false);
    }

    /// The keys go back to the app's web view while the page has them, as it hides or goes: a
    /// page out of sight never keeps the keyboard, nor one over which the ui has a field. The page
    /// takes them only by the person's click.
    fn give_back_keys(&self) {
        let Some(window) = self.slot.window() else {
            return;
        };
        let ours = window
            .firstResponder()
            .and_then(|responder| responder.downcast::<NSView>().ok())
            .is_some_and(|view| view.isDescendantOf(&self.slot));
        if ours && let Some((_, app)) = self.app_view() {
            window.makeFirstResponder(Some(&app));
        }
    }

    /// What the person sees and acts on: the small window while there is one, else the page.
    fn top(&self) -> Retained<WKWebView> {
        self.delegate.small().unwrap_or_else(|| self.web.clone())
    }

    /// Loads `url`; false when it is no address at all.
    pub fn load(&self, url: &str) -> bool {
        let Some(url) = NSURL::URLWithString(&NSString::from_str(url)) else {
            return false;
        };
        self.delegate.close_small();
        // SAFETY: a load of the page's own view, on the main thread.
        unsafe { self.web.loadRequest(&NSURLRequest::requestWithURL(&url)) };
        true
    }

    /// Back, Forward, Reload or Stop.
    pub fn go(&self, step: Step) {
        let top = self.top();
        // SAFETY: a property read of the page's own view, on the main thread.
        if step == Step::Back && self.delegate.is_small(&top) && !unsafe { top.canGoBack() } {
            return self.delegate.close_small();
        }
        // SAFETY: the page's own view's navigation, on the main thread; each answers a navigation
        // or none, which nothing here needs.
        unsafe {
            match step {
                Step::Back => drop(top.goBack()),
                Step::Forward => drop(top.goForward()),
                Step::Reload => drop(top.reload()),
                Step::Stop => top.stopLoading(),
            }
        }
    }

    /// Runs `script` in Localix's content world of the page's main frame; `answered` hears its
    /// value as text, or why there is none.
    pub fn run(&self, script: &str, answered: impl Fn(Result<String, String>) + 'static) {
        let done = RcBlock::new(move |value: *mut AnyObject, error: *mut NSError| {
            // SAFETY: WebKit hands the completion a value and an error that are each nil or live
            // for the call.
            let (value, error) = unsafe { (value.as_ref(), error.as_ref()) };
            let answer = match (
                value.and_then(|value| value.downcast_ref::<NSString>()),
                error,
            ) {
                (Some(text), _) => Ok(text.to_string()),
                (None, Some(error)) => Err(error.localizedDescription().to_string()),
                (None, None) => Err("the script answered nothing".to_owned()),
            };
            answered(answer);
        });
        // SAFETY: an evaluation in the page's own view and Localix's world, on the main thread.
        unsafe {
            self.top()
                .evaluateJavaScript_inFrame_inContentWorld_completionHandler(
                    &NSString::from_str(script),
                    None,
                    &self.world,
                    Some(&done),
                );
        }
    }
}

/// A step of a page's own navigation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    /// The item before.
    Back,
    /// The item after.
    Forward,
    /// The page again.
    Reload,
    /// The load that runs, stopped.
    Stop,
}

impl Drop for Page {
    fn drop(&mut self) {
        self.give_back_keys();
        self.delegate.let_go();
        self.delegate.leave(&self.web);
        // SAFETY: the page's own view and controller, on the main thread: what `open` registered is
        // taken back before the view goes.
        unsafe {
            self.web
                .configuration()
                .userContentController()
                .removeScriptMessageHandlerForName_contentWorld(
                    &NSString::from_str(HANDLER),
                    &self.world,
                );
        }
        self.slot.removeFromSuperview();
    }
}
