//! The small window that stands over other apps (`src/spot`): a panel of the system's own that has the keys while
//! the app under it stays in front, on every space and over a full screen. A window cannot be made one after it was
//! begun, so the panel is the app's own and the page is moved into it, glass under it; the window it came from is never
//! shown. The page never changes its size: it is drawn a moment after it is told of one, and a corner drawn by it would come
//! and go. The card is cut out of it here, with its round corners and its line, and glides from one height to the next
//! (`card/moves.rs`), out of the chat it belongs to and home to it (`card/glides.rs`). Folded it is a shelf at the screen's edge, which its page draws
//! whole, with nothing of the card's own round it (`card/ground.rs`). The app is one with windows of its own
//! (TERM-203), and none of them comes in front, is hidden or hears a key by what is done in the card. All of it on the main
//! thread.

mod drawn;
mod full;
mod glides;
mod ground;
mod keys;
mod moves;
mod parts;
mod place;
mod pointer;
mod rate;
mod under;

pub use full::is_full;
pub(crate) use full::{in_order, window_of};
pub use parts::parts;
pub use place::Frame;
pub use pointer::drag;

use ground::{black, dressed, ground, rounded};
use place::{Inset as _, MARGIN, PAGE, placed};
use std::cell::{Cell, RefCell};
use std::ptr::NonNull;

use block2::RcBlock;
use localix_steady::steady;
use objc2::rc::{Allocated, Retained};
use objc2::runtime::{AnyClass, AnyObject, NSObjectProtocol, ProtocolObject};
use objc2::{DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send};
use objc2_app_kit::{
    NSAppearance, NSAppearanceCustomization as _, NSAppearanceNameAqua, NSAppearanceNameDarkAqua,
    NSApplication, NSAutoresizingMaskOptions, NSBackingStoreType, NSColor, NSEvent, NSEventMask,
    NSPanel, NSView, NSWindow, NSWindowCollectionBehavior, NSWindowDelegate, NSWindowStyleMask,
};
use objc2_foundation::{NSNotification, NSPoint, NSRect, NSSize};

/// Over the menus of other apps, as the system's own search is.
const LEVEL: isize = 101;
/// Whether the card has the keys of the keyboard.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Keys {
    /// It takes them.
    Taken,
    /// They stay where they are.
    Left,
    /// The card gives them back to the app under it, and hears the clicks there.
    Given,
    /// It stands over every app, only to be noticed, and a press on it takes none.
    Never,
    /// As [`Keys::Never`], and has nothing to say: it leaves a full screen alone.
    Quiet,
}

impl Keys {
    /// It is folded to an edge of the screen.
    const fn folded(self) -> bool {
        matches!(self, Self::Never | Self::Quiet)
    }
}

/// What the person does while the card is seen.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Told {
    /// They go to another app.
    Away,
    /// They came to the card: it has the keys.
    Came,
    /// They went from it into the app under it, which has the keys now.
    Went,
    /// They clicked there.
    Touched,
    /// The pointer is at this place of the page, from its top left; none, over none of the card. The page itself hears of none while the card
    /// has no keys.
    Points(Option<(f64, f64)>),
    /// They dragged the open card here.
    Moved(Frame),
    /// The folded one is dragged: where the pointer took it, and where it is, from the top left of the first screen. Where the card goes
    /// is the app's to say.
    Slides((f64, f64), (f64, f64)),
    /// It was let go.
    Slid,
    /// It has come home ([`lands`]).
    Landed,
}

type Hears = Box<dyn Fn(Told)>;

#[derive(Clone)]
struct Held {
    panel: Retained<Panel>,
    page: Retained<NSView>,
    /// What cuts the card out of the page.
    cut: Retained<NSView>,
    /// What lies under it, and whether that has a shadow of its own.
    ground: Retained<NSView>,
    shadowed: bool,
    /// The window the page came from, which has it back before it is closed.
    from: Retained<NSWindow>,
}

thread_local! {
    static CARD: RefCell<Option<Held>> = const { RefCell::new(None) };
    /// What listens to the clicks in other apps, while the card is seen.
    static HEARS: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
    /// Whether it is fixed to the light or the dark; none, it is as the system is.
    static LOOKS: Cell<Option<bool>> = const { Cell::new(None) };
    /// It is put away by the app, and not left by the person.
    static HIDING: Cell<bool> = const { Cell::new(false) };
    /// It stands where it is to be opened ([`opens`]).
    static OPENS: Cell<bool> = const { Cell::new(false) };
    /// How it was shown last.
    static HAS: Cell<Keys> = const { Cell::new(Keys::Left) };
}

define_class!(
    // SAFETY: NSPanel asks nothing of its subclasses that is not done here, and this one has no Drop.
    #[unsafe(super(NSPanel))]
    #[thread_kind = MainThreadOnly]
    #[name = "LocalixCard"]
    #[ivars = Hears]
    struct Panel;

    unsafe impl NSObjectProtocol for Panel {}

    impl Panel {
        /// A window with no title has the keys only where it says so.
        #[unsafe(method(canBecomeKeyWindow))]
        fn can_become_key(&self) -> bool {
            !HAS.get().folded()
        }

        /// A chord pressed in it, before the menu bar hears of any.
        #[unsafe(method(performKeyEquivalent:))]
        fn key_equivalent(&self, event: &NSEvent) -> bool {
            // SAFETY: the method it stands in for, with what that was called with.
            let taken: bool = unsafe { msg_send![super(self), performKeyEquivalent: event] };
            taken || steady(|| keys::ends(event)).unwrap_or(true)
        }
    }

    unsafe impl NSWindowDelegate for Panel {
        #[unsafe(method(windowDidResignKey:))]
        fn did_resign_key(&self, _note: &NSNotification) {
            if !HIDING.get() {
                steady(|| (self.ivars())(Told::Went));
            }
        }

        #[unsafe(method(windowDidBecomeKey:))]
        fn did_become_key(&self, _note: &NSNotification) {
            steady(|| (self.ivars())(Told::Came));
        }
    }
);

impl Panel {
    fn new(main: MainThreadMarker, hears: Hears) -> Retained<Self> {
        let this: Allocated<Self> = Self::alloc(main);
        let this = this.set_ivars(hears);
        let style = NSWindowStyleMask::Borderless | NSWindowStyleMask::NonactivatingPanel;
        // SAFETY: NSWindow's designated initializer, with values of its own types.
        unsafe {
            msg_send![super(this), initWithContentRect: NSRect::new(NSPoint::ZERO, NSSize::new(4.0 * MARGIN, 4.0 * MARGIN)), styleMask: style,
                backing: NSBackingStoreType::Buffered, defer: true]
        }
    }
}

/// Moves the page of the app's window at `address` into the card; `hears` is told what the person does. False
/// off the main thread, or where no window with a page stands there.
pub fn stand(address: usize, hears: Hears) -> bool {
    let Some(main) = MainThreadMarker::new() else {
        return false;
    };
    // One of the app's own, looked up: an address of something else is none of them.
    let windows = NSApplication::sharedApplication(main).windows();
    let from = (0..windows.count())
        .map(|at| windows.objectAtIndex(at))
        .find(|one| Retained::as_ptr(one).addr() == address);
    let Some((from, page)) = from.and_then(|from| Some((from.clone(), from.contentView()?))) else {
        return false;
    };
    let panel = Panel::new(main, hears);
    panel.setDelegate(Some(ProtocolObject::from_ref(&*panel)));
    panel.setLevel(LEVEL);
    panel.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::Transient,
    );
    panel.setOpaque(false);
    panel.setBackgroundColor(Some(&NSColor::clearColor()));
    panel.setHidesOnDeactivate(false);
    panel.setAcceptsMouseMovedEvents(true);
    // It is of the app in front: Localix Code hidden, or with its last window put away, takes it along nowhere.
    panel.setCanHide(false);
    // SAFETY: it is held here until the app ends.
    unsafe { panel.setReleasedWhenClosed(false) };
    look(&panel);
    let clear = NSView::new(main);
    panel.setContentView(Some(&clear));
    let (ground, shadowed) = ground(main);
    // Glass has a shadow of its own; the window casts that of what has none.
    panel.setHasShadow(!shadowed);
    clear.addSubview(&ground);
    // Its right edge stays with the card's, as its foot does: the page is drawn in that corner.
    page.setAutoresizingMask(NSAutoresizingMaskOptions::ViewMinXMargin);
    page.setFrame(NSRect::new(NSPoint::ZERO, PAGE));
    let cut = pointer::sight(main);
    rounded(&cut);
    cut.addSubview(&page);
    clear.addSubview(&cut);
    rate::follows_screen(&page);
    // Both follow the panel, on its way to another size too.
    for part in [&ground, &cut] {
        part.setFrame(clear.bounds().inset(MARGIN));
        part.setAutoresizingMask(
            NSAutoresizingMaskOptions::ViewWidthSizable
                | NSAutoresizingMaskOptions::ViewHeightSizable,
        );
    }
    // The window has given its page away, and whoever asks one with no content view for it ends the app.
    from.setContentView(Some(&NSView::new(main)));
    CARD.with(|card| {
        *card.borrow_mut() = Some(Held {
            panel,
            page,
            cut,
            ground,
            shadowed,
            from,
        });
    });
    under::follow_front();
    pointer::drags();
    full::watch();
    true
}

/// Whether the keys of the keyboard are the card's now.
#[must_use]
pub fn has_keys() -> bool {
    let mut has = false;
    with(|held| has = held.panel.isKeyWindow());
    has
}

/// The keys go to the card and to its page.
fn takes(held: &Held) {
    held.panel.makeKeyAndOrderFront(None);
    held.panel
        .makeFirstResponder(Some(first(&held.page).as_deref().unwrap_or(&held.page)));
}

/// Gives the card in sight the keys, as a press on it does.
pub fn takes_keys() {
    with(|held| {
        if held.panel.isVisible() && held.panel.canBecomeKeyWindow() {
            takes(held);
        }
    });
}

/// Shows it at `frame`, or moves it there: the foot of the page is what stays. `from`: it comes out of what stands there. Folded or
/// unfolded, it is another thing than it was, and comes in its own place.
pub fn show(frame: Frame, keys: Keys, from: Option<Frame>) {
    with(|held| {
        let seen = held.panel.isVisible();
        if (keys.folded() || keys == Keys::Given) && held.panel.isKeyWindow() {
            // Gone and there again within one drawing, it has given the keys to the app in front.
            out(held);
            held.panel.orderFrontRegardless();
        }
        let last = HAS.replace(keys);
        if under::anew(last, keys, seen) {
            under::stands();
        }
        let to = pointer::held(&held.panel, placed(moves::within(frame, PAGE)));
        let is_other = last.folded() != keys.folded();
        // It is there already, and only grows.
        let opens = OPENS.replace(false) && !keys.folded() && from.is_none();
        let anew = is_other || glides::is_folding() || (keys.folded() && !seen);
        let begins = match from {
            _ if opens => None,
            Some(from) => Some(placed(glides::within(from))),
            // The chat comes out of the very card that was pressed.
            None if is_other && !keys.folded() => Some(parts::mouth(held).unwrap_or(to)),
            None => anew.then_some(to),
        };
        // Called back on its way home, it comes out again from where it is.
        let far = opens || begins.is_some() || glides::is_home();
        if let Some(begins) = begins {
            glides::stands(&held.panel, begins);
        }
        let room = held.cut.bounds().size.width;
        (held.page).setFrameOrigin(NSPoint::new(room - PAGE.width, 0.0));
        dressed(held, keys.folded());
        if opens {
            // The page draws the chat a moment after it has told its size.
            drawn::once(&held.page, || with(|held| black(held, false)));
        } else {
            black(held, false);
        }
        if !far && !glides::follows(&held.panel, to) {
            let grows = seen && !keys.folded() && moves::grows(held.panel.frame(), to);
            moves::bring(&held.panel, to, grows);
        }
        if keys == Keys::Taken {
            takes(held);
        } else {
            held.panel.orderFrontRegardless();
        }
        if begins.is_some() && full::is_unwanted(&held.panel) {
            glides::stays(&held.panel, to);
        } else if begins.is_some() {
            glides::comes(&held.panel, &held.page, to);
        } else if far {
            glides::out(&held.panel, to);
        }
        full::minds(&held.panel);
        parts::minds(held);
        listen(!keys.folded());
    });
}

/// The folded card is about to be opened. What was pressed of it gets the ground of an open one at once and stands alone, where it is, with the
/// page under it as it was: so nothing is between the two while the page draws the chat.
pub fn opens() {
    with(|held| {
        let mouth = parts::mouth(held).filter(|_| held.panel.isVisible() && HAS.get().folded());
        let Some(mouth) = mouth else { return };
        let (was, at) = (held.panel.frame().origin, held.page.frame().origin);
        glides::ends(&held.panel);
        held.panel.setFrame_display(mouth, false);
        let moved = NSPoint::new(was.x - mouth.origin.x, was.y - mouth.origin.y);
        held.page
            .setFrameOrigin(NSPoint::new(at.x + moved.x, at.y + moved.y));
        dressed(held, false);
        black(held, true);
        OPENS.set(true);
    });
}

/// It fades where it is: another showing of it comes next.
pub fn fades() {
    with(|held| {
        if held.panel.isVisible() {
            glides::folds(&held.panel);
        }
    });
}

/// It goes home to the chat at `at`, or, none, stays where it is, and fades; what hears is told once it is gone, and hides it.
pub fn lands(at: Option<Frame>) {
    listen(false);
    with(|held| {
        let to = at.map(|at| placed(glides::within(at)));
        glides::home(&held.panel, to, || {
            with(|held| (held.panel.ivars())(Told::Landed));
        });
    });
}

/// Hears, or no more, the person click in the app under the card, which needs no leave of the system's, as hearing them type
/// would. All the while the card is in sight, though it has the keys: begun by the press that takes them from it,
/// the end of that very press is never told.
fn listen(on: bool) {
    if on == HEARS.with(|hears| hears.borrow().is_some()) {
        return;
    }
    if let Some(last) = HEARS.take() {
        // SAFETY: it is what the system gave for a monitor, removed once.
        unsafe { NSEvent::removeMonitor(&last) };
    }
    if on {
        let heard = RcBlock::new(|_: NonNull<NSEvent>| {
            steady(|| with(|held| (held.panel.ivars())(Told::Touched)));
        });
        HEARS.set(NSEvent::addGlobalMonitorForEventsMatchingMask_handler(
            NSEventMask::LeftMouseUp,
            &heard,
        ));
    }
}

/// The app's windows look so now, and the card as they do, now or once there is one.
pub fn appear(light: Option<bool>) {
    LOOKS.set(light);
    with(|held| look(&held.panel));
}

fn look(panel: &Panel) {
    let named = LOOKS.get().and_then(|light| {
        // SAFETY: AppKit's static names, valid for the process's lifetime.
        let name = unsafe {
            if light {
                NSAppearanceNameAqua
            } else {
                NSAppearanceNameDarkAqua
            }
        };
        NSAppearance::appearanceNamed(name)
    });
    panel.setAppearance(named.as_deref());
}

/// Out of sight; the keys go back to the app in front.
pub fn hide() {
    listen(false);
    with(|held| {
        out(held);
        glides::ends(&held.panel);
    });
    // Out of sight it has nothing under the pointer, and is told of it anew.
    pointer::lost();
}

fn out(held: &Held) {
    HIDING.set(true);
    held.panel.orderOut(None);
    HIDING.set(false);
}

/// Gives the page back to its window, which is about to be closed.
pub fn gone() {
    under::gone();
    pointer::gone();
    full::gone();
    if let Some(held) = CARD.take() {
        held.from.setContentView(Some(&held.page));
        held.panel.setDelegate(None);
        held.panel.close();
    }
}

/// The web view in the page's container: it takes the keys, not what is around it.
fn first(page: &NSView) -> Option<Retained<NSView>> {
    let web = AnyClass::get(c"WKWebView")?;
    if page.isKindOfClass(web) {
        return Some(page.into());
    }
    let all = page.subviews();
    (0..all.count()).find_map(|at| first(&all.objectAtIndex(at)))
}

fn with(work: impl FnOnce(&Held)) {
    // Showing or hiding it tells what hears, which may come back here: nothing is borrowed meanwhile.
    let held = CARD.with(|card| card.borrow().clone());
    if let Some(held) = held {
        work(&held);
    }
}
