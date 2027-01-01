//! The card takes the page out of the app's window, and that window must still have a content view: whoever asks a
//! window for its own (every one is asked as the fingers come down on the trackpad) ends the app where there is none.
//! And the card says where the pointer is on it, though it has not the keys, and told to go it is out of sight a moment later.
//! No window is shown for it.

#[cfg(target_os = "macos")]
fn main() -> Result<(), &'static str> {
    use std::cell::RefCell;
    use std::rc::Rc;

    use localix_macos::card;
    use objc2::rc::Retained;
    use objc2::{MainThreadMarker, MainThreadOnly as _};
    use objc2_app_kit::{NSApplication, NSBackingStoreType, NSWindow, NSWindowStyleMask};
    use objc2_foundation::{NSPoint, NSRect, NSSize};

    let main = MainThreadMarker::new().ok_or("a test without the harness is on the main thread")?;
    let _app = NSApplication::sharedApplication(main);
    let room = NSRect::new(NSPoint::ZERO, NSSize::new(400.0, 300.0));
    // SAFETY: NSWindow's designated initializer; the window is held here to the end and never closed.
    #[allow(unsafe_code)]
    let window = unsafe {
        let window = NSWindow::initWithContentRect_styleMask_backing_defer(
            NSWindow::alloc(main),
            room,
            NSWindowStyleMask::Borderless,
            NSBackingStoreType::Buffered,
            false,
        );
        window.setReleasedWhenClosed(false);
        window
    };
    let page = window.contentView().ok_or("a new window has a page")?;

    let told = Rc::new(RefCell::new(Vec::new()));
    let heard = Rc::clone(&told);
    let hears = Box::new(move |what| heard.borrow_mut().push(what));
    let stands = card::stand(Retained::as_ptr(&window).addr(), hears);
    assert!(stands, "the card stands on the window's page");
    points(main)?;
    assert_eq!(
        *told.borrow(),
        [
            // Its lower left corner.
            card::Told::Points(Some((0.0, 800.0))),
            card::Told::Points(None)
        ],
        "where it is in the page, and once that it has left"
    );
    goes(main)?;
    let left = window
        .contentView()
        .ok_or("the window the page was taken from still has a content view")?;
    assert!(left != page, "and it is not the page, which is in the card");
    let holder = left.window().ok_or("the view is in its window")?;
    assert!(holder == window, "so the window is found by its view");

    card::gone();
    assert!(
        window.contentView() == Some(page),
        "the page is back in its window"
    );
    println!("the window behind the card keeps a content view: ok");
    Ok(())
}

/// Shown at a place it is there, without the keys; told to go it is out of sight a moment later, and called back meanwhile it stays.
#[cfg(target_os = "macos")]
fn goes(main: objc2::MainThreadMarker) -> Result<(), &'static str> {
    use localix_macos::card::{Frame, Keys, goes, show};
    use objc2_app_kit::NSApplication;
    use objc2_foundation::{NSDate, NSRunLoop, NSSize};

    let class = objc2::runtime::AnyClass::get(c"LocalixCard").ok_or("the card is a panel")?;
    let panel = (NSApplication::sharedApplication(main).windows().iter())
        .find(|window| objc2::runtime::NSObjectProtocol::isKindOfClass(&**window, class))
        .ok_or("it stands")?;
    let passes = || {
        let until = NSDate::dateWithTimeIntervalSinceNow(0.5);
        NSRunLoop::currentRunLoop().runUntilDate(&until);
    };
    let at = Frame {
        x: 0.0,
        y: 100.0,
        width: 600.0,
        height: 500.0,
    };
    show(at, Keys::Quiet);
    assert!(panel.isVisible() && !panel.isKeyWindow());
    assert_eq!(panel.frame().size, NSSize::new(600.0, 500.0));
    goes();
    show(at, Keys::Quiet);
    passes();
    assert!(panel.isVisible(), "it was called back");
    goes();
    passes();
    assert!(!panel.isVisible(), "it is gone");
    Ok(())
}

/// The pointer moves over the card and leaves it, as the system says it to the view it watches: whichever app is in front, and
/// whichever window has the keys.
#[cfg(target_os = "macos")]
fn points(main: objc2::MainThreadMarker) -> Result<(), &'static str> {
    use objc2::runtime::{AnyClass, NSObjectProtocol as _};
    use objc2_app_kit::{
        NSApplication, NSEvent, NSEventModifierFlags, NSEventType, NSTrackingAreaOptions,
    };
    use objc2_foundation::NSPoint;

    let class = AnyClass::get(c"LocalixCardSight").ok_or("the card has a view that sees")?;
    let sight = (NSApplication::sharedApplication(main).windows().iter())
        .filter_map(|window| window.contentView())
        .find(|view| view.isKindOfClass(class))
        .ok_or("it stands in the card")?;
    let areas = sight.trackingAreas();
    let area = areas.firstObject().ok_or("it is watched")?;
    let options = area.options();
    assert!(options.contains(NSTrackingAreaOptions::ActiveAlways));
    assert!(options.contains(NSTrackingAreaOptions::MouseEnteredAndExited));
    assert!(options.contains(NSTrackingAreaOptions::MouseMoved));
    let event = NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
        NSEventType::MouseMoved, NSPoint::ZERO, NSEventModifierFlags::empty(), 0.0, 0, None, 0, 0, 0.0,
    )
    .ok_or("an event is made")?;
    sight.mouseMoved(&event);
    sight.mouseExited(&event);
    sight.mouseExited(&event);
    Ok(())
}

#[cfg(not(target_os = "macos"))]
fn main() {}
