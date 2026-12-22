//! The menu of the app's icon in the Dock: the system asks the app's delegate for it each time the
//! icon is held or pressed with the second button (`applicationDockMenu:`), and lists the windows
//! over it by itself. The delegate is the window library's, whose class has no such method, so one
//! is added to it; the menu it answers is this module's, made anew by [`show`], each row told to
//! `heard` by its id.

use std::cell::{OnceCell, RefCell};

use objc2::ffi::class_addMethod;
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, Imp, NSObject, NSObjectProtocol, Sel};
use objc2::{DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send, sel};
use objc2_app_kit::{NSApplication, NSMenu, NSMenuItem};
use objc2_foundation::NSString;

/// What hears a row picked, by its id.
type Heard = Box<dyn Fn(String)>;

/// A row of the menu.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Row {
    /// What `heard` is told when it is picked.
    pub id: String,
    /// What it says.
    pub title: String,
}

/// The rows' target's own state: who hears them.
struct Rows {
    heard: Heard,
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and `Target` implements no `Drop`.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "LocalixCodeDockRows"]
    #[ivars = Rows]
    struct Target;

    // SAFETY: NSObjectProtocol has no safety requirements.
    unsafe impl NSObjectProtocol for Target {}

    impl Target {
        // SAFETY: an action's signature, the item that sent it its one argument.
        #[unsafe(method(picked:))]
        fn picked(&self, item: &NSMenuItem) {
            let id = item.representedObject().and_then(|id| id.downcast::<NSString>().ok());
            if let Some(id) = id {
                (self.ivars().heard)(id.to_string());
            }
        }
    }
);

impl Target {
    fn new(mtm: MainThreadMarker, heard: Heard) -> Retained<Self> {
        let this = Self::alloc(mtm).set_ivars(Rows { heard });
        // SAFETY: `init` is NSObject's designated initializer, called once on a fresh allocation.
        unsafe { msg_send![super(this), init] }
    }
}

thread_local! {
    /// The rows' target, kept for the app's whole life: an item holds its target weakly.
    static TARGET: OnceCell<Retained<Target>> = const { OnceCell::new() };
    /// The menu the Dock is answered with; the main thread's alone, as the system asks there.
    static MENU: RefCell<Option<Retained<NSMenu>>> = const { RefCell::new(None) };
}

/// `applicationDockMenu:` of the app's delegate.
extern "C-unwind" fn dock_menu(_: &AnyObject, _: Sel, _: &AnyObject) -> *mut NSMenu {
    MENU.with_borrow(|menu| {
        menu.clone()
            .map_or(std::ptr::null_mut(), Retained::autorelease_return)
    })
}

/// Has the Dock ask this module for the icon's menu, each row picked told to `heard`. Called once,
/// on the main thread, with the app's delegate in place; whether the Dock will ask.
pub fn follow_dock(heard: Heard) -> bool {
    let Some(mtm) = MainThreadMarker::new() else {
        return false;
    };
    let Some(delegate) = NSApplication::sharedApplication(mtm).delegate() else {
        return false;
    };
    let delegate: &AnyObject = delegate.as_ref();
    type Asked = extern "C-unwind" fn(&AnyObject, Sel, &AnyObject) -> *mut NSMenu;
    // SAFETY: `dock_menu` has the method's signature, an object answered for the app asking
    // (`@@:@`), and a method's implementation is called only as its own signature says.
    let answer = unsafe { std::mem::transmute::<Asked, Imp>(dock_menu) };
    // SAFETY: the class is a registered one, and the types' text is the signature's, ended by NUL.
    let added = unsafe {
        class_addMethod(
            std::ptr::from_ref(delegate.class()).cast_mut(),
            sel!(applicationDockMenu:),
            answer,
            c"@@:@".as_ptr(),
        )
    };
    added.as_bool() && TARGET.with(|target| target.set(Target::new(mtm, heard)).is_ok())
}

/// Makes the icon's menu of `rows`, a line between those of `groups`. On the main thread.
pub fn show(groups: &[Vec<Row>]) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let menu = NSMenu::new(mtm);
    for (at, group) in groups.iter().filter(|group| !group.is_empty()).enumerate() {
        if at > 0 {
            menu.addItem(&NSMenuItem::separatorItem(mtm));
        }
        for row in group {
            menu.addItem(&item(mtm, row));
        }
    }
    MENU.replace(Some(menu));
}

fn item(mtm: MainThreadMarker, row: &Row) -> Retained<NSMenuItem> {
    let item = NSMenuItem::new(mtm);
    item.setTitle(&NSString::from_str(&row.title));
    let id = NSString::from_str(&row.id);
    TARGET.with(|target| {
        // SAFETY: the target answers `picked:` with one item, reads a string from its object, and
        // lives as long as the app.
        unsafe {
            item.setTarget(target.get().map(|target| {
                let target: &AnyObject = target;
                target
            }));
            item.setAction(Some(sel!(picked:)));
            item.setRepresentedObject(Some(&id));
        }
    });
    item
}
