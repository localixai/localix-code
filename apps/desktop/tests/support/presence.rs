//! The window's three states, through real windows (unseen, as every test's): a shown window
//! opens as the window, it is put away only when the person asks and comes back only when they
//! open the app, the agent's acts never change which, putting it away never reflows the page nor
//! stops it drawing, and localix-code is never the active app.

use std::time::{Duration, Instant};

use localix_code::browser::{Browser, Panel};
use serde_json::{Value, json};

/// Until `want` holds, within ten seconds.
fn until(what: &str, want: impl Fn() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(10);
    while !want() {
        assert!(Instant::now() < deadline, "never: {what}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// The page's frame count over `span`: it rises while the window keeps drawing.
fn frames(browser: &Browser, panel: &Panel, span: Duration) -> (u64, u64) {
    let count = "window.seen = 0; (function f() { window.seen++; requestAnimationFrame(f); })(); 1";
    browser.peek(panel, count).unwrap();
    let read = || {
        browser
            .peek(panel, "window.seen")
            .unwrap()
            .as_u64()
            .unwrap()
    };
    let first = read();
    std::thread::sleep(span);
    (first, read())
}

/// The page's size, as it lays itself out.
fn viewport(browser: &Browser, panel: &Panel) -> Value {
    browser.peek(panel, "[innerWidth, innerHeight]").unwrap()
}

pub(crate) fn scenario(browser: &Browser) {
    // The window the scenarios before left: no tab in it, as they closed theirs.
    let empty = browser.listing().is_some_and(|tabs| tabs.is_empty());
    assert!(empty, "nothing is open yet");
    let page = "<!doctype html><html><head><title>presence</title></head><body></body></html>";
    let panel = browser.panel(5, "session 5 · sh", page.into());
    let tab = format!("t{}", panel.id());
    until("the page loads", || {
        browser.peek(&panel, "document.readyState") == Ok(json!("complete"))
    });

    // The first tab opens as the window; nothing the agent does puts it away.
    until("the window", || browser.presented() == Some("expanded"));
    browser.act(&tab, false).unwrap();
    assert_eq!(browser.presented(), Some("expanded"));
    let size = viewport(browser, &panel);
    assert!(
        size[0].as_u64() >= Some(600) && size[1].as_u64() >= Some(400),
        "{size}"
    );
    // The person puts it away (the yellow button, ⌘M): out of sight, it keeps drawing.
    browser.click("collapse");
    until("the window put away", || {
        browser.presented() == Some("away")
    });
    let (first, later) = frames(browser, &panel, Duration::from_millis(500));
    assert!(
        later > first + 5,
        "the page stopped drawing: {first} to {later}"
    );
    assert_eq!(
        viewport(browser, &panel),
        size,
        "putting it away resized the page"
    );

    // Nothing the agent does brings it back: it shows a tab.
    browser.act(&tab, false).unwrap();
    assert_eq!(browser.presented(), Some("away"));

    // The person opens the app (its Dock icon): the window is back, the page as big as it was.
    browser.present();
    until("the window back", || {
        browser.presented() == Some("expanded")
    });
    assert_eq!(
        viewport(browser, &panel),
        size,
        "bringing it back resized the page"
    );
    browser.act(&tab, false).unwrap();
    assert_eq!(browser.presented(), Some("expanded"));

    // The last tab closed, the window stays, with no tab.
    drop(panel);
    until("no tab left", || {
        browser.listing().is_some_and(|tabs| tabs.is_empty())
    });
    assert_ne!(browser.presented(), Some("hidden"), "the window stays");
    // As the person leaves it: the window on screen, for the scenarios after.
    browser.present();
    until("the window again", || {
        browser.presented() == Some("expanded")
    });
}

/// Whether this process is the app the person's keys go to, polled while `during` runs.
#[cfg(target_os = "macos")]
pub(crate) fn never_active(during: impl FnOnce()) {
    use std::sync::atomic::{AtomicBool, Ordering};
    let stop = AtomicBool::new(false);
    let seen = AtomicBool::new(false);
    std::thread::scope(|scope| {
        scope.spawn(|| {
            while !stop.load(Ordering::SeqCst) {
                if super::panel::active() {
                    seen.store(true, Ordering::SeqCst);
                }
                std::thread::sleep(Duration::from_millis(10));
            }
        });
        during();
        stop.store(true, Ordering::SeqCst);
    });
    assert!(
        !seen.load(Ordering::SeqCst),
        "the process became the active app: it took the person's keys"
    );
}

#[cfg(not(target_os = "macos"))]
pub(crate) fn never_active(during: impl FnOnce()) {
    during();
}
