//! A question of the system's own over a window of the app: its words, its buttons, and which was pressed. The app goes on
//! behind it, since a sheet holds only the window it is over.

use block2::RcBlock;
use objc2::MainThreadMarker;
use objc2::rc::Retained;
use objc2_app_kit::{NSAlert, NSAlertFirstButtonReturn, NSApplication, NSModalResponse, NSWindow};
use objc2_foundation::NSString;

/// A sheet with `title`, `message` and its buttons, the first the one Return presses.
pub(crate) fn sheet(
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
pub(crate) fn put(alert: &NSAlert, window: &NSWindow, answered: impl Fn(bool) + 'static) {
    let done = RcBlock::new(move |answer: NSModalResponse| {
        answered(answer == NSAlertFirstButtonReturn);
    });
    alert.beginSheetModalForWindow_completionHandler(window, Some(&done));
}

/// Asks over the window at `window`, by its address; `answered` hears whether the first of `buttons` was pressed. On the main
/// thread; where the window is gone, nothing is asked.
pub fn ask(
    window: usize,
    title: &str,
    message: &str,
    buttons: &[&str],
    answered: impl Fn(bool) + 'static,
) {
    let Some(main) = MainThreadMarker::new() else {
        return;
    };
    let all = NSApplication::sharedApplication(main).windows();
    let over = all
        .iter()
        .find(|each| Retained::as_ptr(each).addr() == window);
    if let Some(over) = over {
        let alert = sheet(main, title, &NSString::from_str(message), buttons);
        put(&alert, &over, answered);
    }
}
