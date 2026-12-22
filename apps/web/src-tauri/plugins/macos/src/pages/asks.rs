//! What a page asks the person, put as the system puts it: its `alert`, `confirm` and `prompt`, the
//! files its field wants, and a name and password a server wants. Each is a sheet of the window,
//! naming the site it comes from, since its words are a stranger's. A page out of sight asks
//! nothing: it is answered at once as a person who said no, so no sheet comes over work the page
//! has no part in.

use block2::{DynBlock, RcBlock};
use objc2::rc::Retained;
use objc2::runtime::Bool;
use objc2::{MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{
    NSAlert, NSAlertFirstButtonReturn, NSModalResponse, NSModalResponseOK, NSOpenPanel,
    NSSecureTextField, NSTextField, NSView, NSWindow,
};
use objc2_core_foundation::{CGPoint, CGRect, CGSize};
use objc2_foundation::{
    NSArray, NSString, NSURL, NSURLAuthenticationChallenge, NSURLAuthenticationMethodDefault,
    NSURLAuthenticationMethodHTTPBasic, NSURLAuthenticationMethodHTTPDigest, NSURLCredential,
    NSURLCredentialPersistence, NSURLSessionAuthChallengeDisposition,
};
use objc2_web_kit::{WKFrameInfo, WKOpenPanelParameters, WKWebView};

/// A field of a sheet, and the space between two.
const FIELD: CGSize = CGSize {
    width: 260.0,
    height: 24.0,
};
const GAP: f64 = 8.0;

/// The window a page's sheet comes over; none while the page is out of sight.
fn window_of(web: &WKWebView) -> Option<Retained<NSWindow>> {
    if web.isHiddenOrHasHiddenAncestor() {
        return None;
    }
    web.window()
}

/// The site a frame's words come from, as a person reads it.
fn site(frame: &WKFrameInfo) -> String {
    // SAFETY: property reads of the frame WebKit hands the delegate, on the main thread.
    let host = unsafe { frame.securityOrigin().host() }.to_string();
    if host.is_empty() {
        "This page".to_owned()
    } else {
        host
    }
}

/// A sheet with `title`, `message` and its buttons, the first the one Return presses.
fn sheet(
    main: MainThreadMarker,
    title: &str,
    message: &NSString,
    buttons: &[&str],
) -> Retained<NSAlert> {
    let alert = NSAlert::new(main);
    alert.setMessageText(&NSString::from_str(title));
    alert.setInformativeText(message);
    for button in buttons {
        alert.addButtonWithTitle(&NSString::from_str(button));
    }
    alert
}

/// Puts `alert` over `window`; `answered` hears whether its first button was pressed.
fn put(alert: &NSAlert, window: &NSWindow, answered: impl Fn(bool) + 'static) {
    let done = RcBlock::new(move |answer: NSModalResponse| {
        answered(answer == NSAlertFirstButtonReturn);
    });
    alert.beginSheetModalForWindow_completionHandler(window, Some(&done));
}

/// Where the field `at` from the bottom stands in a sheet's own view.
const fn place(at: f64) -> CGRect {
    CGRect {
        origin: CGPoint {
            x: 0.0,
            y: at * (FIELD.height + GAP),
        },
        size: FIELD,
    }
}

pub(super) fn alert(
    web: &WKWebView,
    frame: &WKFrameInfo,
    message: &NSString,
    done: &DynBlock<dyn Fn()>,
) {
    let Some(window) = window_of(web) else {
        return done.call(());
    };
    let asked = sheet(web.mtm(), &site(frame), message, &["OK"]);
    let done = done.copy();
    put(&asked, &window, move |_| done.call(()));
}

pub(super) fn confirm(
    web: &WKWebView,
    frame: &WKFrameInfo,
    message: &NSString,
    done: &DynBlock<dyn Fn(Bool)>,
) {
    let Some(window) = window_of(web) else {
        return done.call((Bool::NO,));
    };
    let asked = sheet(web.mtm(), &site(frame), message, &["OK", "Cancel"]);
    let done = done.copy();
    put(&asked, &window, move |yes| done.call((Bool::new(yes),)));
}

pub(super) fn prompt(
    web: &WKWebView,
    frame: &WKFrameInfo,
    message: &NSString,
    first: Option<&NSString>,
    done: &DynBlock<dyn Fn(*mut NSString)>,
) {
    let Some(window) = window_of(web) else {
        return done.call((std::ptr::null_mut(),));
    };
    let main = web.mtm();
    let asked = sheet(main, &site(frame), message, &["OK", "Cancel"]);
    let field = NSTextField::initWithFrame(NSTextField::alloc(main), place(0.0));
    if let Some(first) = first {
        field.setStringValue(first);
    }
    asked.setAccessoryView(Some(&field));
    asked.window().setInitialFirstResponder(Some(&field));
    let done = done.copy();
    put(&asked, &window, move |yes| {
        if yes {
            // The page takes the words before they go: WebKit keeps its own copy.
            let words = field.stringValue();
            done.call((Retained::as_ptr(&words).cast_mut(),));
        } else {
            done.call((std::ptr::null_mut(),));
        }
    });
}

/// The files a page's field asks for, picked in the system's own panel; none when given up.
pub(super) fn files(
    web: &WKWebView,
    wanted: &WKOpenPanelParameters,
    done: &DynBlock<dyn Fn(*mut NSArray<NSURL>)>,
) {
    let Some(window) = window_of(web) else {
        return done.call((std::ptr::null_mut(),));
    };
    let panel = NSOpenPanel::openPanel(web.mtm());
    // SAFETY: property reads of what WebKit hands the delegate, on the main thread.
    let (many, folders) = unsafe { (wanted.allowsMultipleSelection(), wanted.allowsDirectories()) };
    panel.setAllowsMultipleSelection(many);
    panel.setCanChooseDirectories(folders);
    panel.setCanChooseFiles(true);
    let done = done.copy();
    let picked = panel.clone();
    let answered = RcBlock::new(move |answer: NSModalResponse| {
        if answer == NSModalResponseOK {
            let files = picked.URLs();
            done.call((Retained::as_ptr(&files).cast_mut(),));
        } else {
            done.call((std::ptr::null_mut(),));
        }
    });
    panel.beginSheetModalForWindow_completionHandler(&window, &answered);
}

/// A name and password `server` wants, asked once: a wrong pair is asked again as WebKit comes
/// back with it. Any other challenge (a certificate) is the system's to settle.
pub(super) fn sign_in(
    web: &WKWebView,
    challenge: &NSURLAuthenticationChallenge,
    done: &DynBlock<dyn Fn(NSURLSessionAuthChallengeDisposition, *mut NSURLCredential)>,
) {
    let space = challenge.protectionSpace();
    let method = space.authenticationMethod();
    // SAFETY: Foundation's static names, valid for the process's lifetime.
    let known = unsafe {
        [
            NSURLAuthenticationMethodDefault,
            NSURLAuthenticationMethodHTTPBasic,
            NSURLAuthenticationMethodHTTPDigest,
        ]
    };
    if !known.iter().any(|one| method.isEqualToString(one)) {
        return done.call((
            NSURLSessionAuthChallengeDisposition::PerformDefaultHandling,
            std::ptr::null_mut(),
        ));
    }
    let Some(window) = window_of(web) else {
        return done.call((
            NSURLSessionAuthChallengeDisposition::CancelAuthenticationChallenge,
            std::ptr::null_mut(),
        ));
    };
    let main = web.mtm();
    let title = format!("Sign in to {}", space.host());
    let plain = !space.receivesCredentialSecurely();
    let message = if plain {
        "Your name and password go to this site unencrypted."
    } else {
        "This site asks for a name and password."
    };
    let message = NSString::from_str(message);
    let asked = sheet(main, &title, &message, &["Sign In", "Cancel"]);
    let both = CGRect {
        origin: CGPoint { x: 0.0, y: 0.0 },
        size: CGSize {
            width: FIELD.width,
            height: FIELD.height.mul_add(2.0, GAP),
        },
    };
    let fields = NSView::initWithFrame(NSView::alloc(main), both);
    let name = NSTextField::initWithFrame(NSTextField::alloc(main), place(1.0));
    name.setPlaceholderString(Some(&NSString::from_str("Name")));
    let word = NSSecureTextField::initWithFrame(NSSecureTextField::alloc(main), place(0.0));
    word.setPlaceholderString(Some(&NSString::from_str("Password")));
    fields.addSubview(&name);
    fields.addSubview(&word);
    // SAFETY: both fields live in the same sheet, on the main thread.
    unsafe { name.setNextKeyView(Some(&word)) };
    asked.setAccessoryView(Some(&fields));
    asked.window().setInitialFirstResponder(Some(&name));
    let done = done.copy();
    put(&asked, &window, move |yes| {
        if !yes {
            return done.call((
                NSURLSessionAuthChallengeDisposition::CancelAuthenticationChallenge,
                std::ptr::null_mut(),
            ));
        }
        let given = NSURLCredential::credentialWithUser_password_persistence(
            &name.stringValue(),
            &word.stringValue(),
            NSURLCredentialPersistence::ForSession,
        );
        done.call((
            NSURLSessionAuthChallengeDisposition::UseCredential,
            Retained::as_ptr(&given).cast_mut(),
        ));
    });
}
