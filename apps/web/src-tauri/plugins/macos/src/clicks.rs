//! A press on one of the app's notices: the system tells the notification center's delegate, an
//! object of the app's own class, which says the notice's key (the Event Center's event it was
//! posted for) to `heard`, with the button pressed and the words written where the notice has them.
//! Set once, as the app starts, so a press that opened the app is heard
//! too; the delegate lives as long as the app, since the center holds it only weakly.

use block2::DynBlock;
use objc2::rc::Retained;
use objc2::runtime::{NSObject, NSObjectProtocol, ProtocolObject};
use objc2::{AnyThread, DefinedClass, define_class, msg_send};
use objc2_user_notifications::{
    UNNotificationResponse, UNTextInputNotificationResponse, UNUserNotificationCenter,
    UNUserNotificationCenterDelegate,
};

/// A press on a notice, as the system tells it.
#[derive(Debug)]
pub struct Press {
    /// The notice's key.
    pub key: String,
    /// The button's identifier, or the system's own for the notice itself.
    pub action: String,
    /// What the person wrote, where the button takes words.
    pub text: Option<String>,
}

/// What hears a press.
type Heard = Box<dyn Fn(Press) + Send + Sync>;

/// The delegate's own state: who hears the presses.
struct Clicks {
    heard: Heard,
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and `Delegate` implements no `Drop`.
    #[unsafe(super(NSObject))]
    #[name = "LocalixCodeNoticeClicks"]
    #[ivars = Clicks]
    struct Delegate;

    // SAFETY: NSObjectProtocol has no safety requirements.
    unsafe impl NSObjectProtocol for Delegate {}

    // SAFETY: the method's signature is the protocol's, as the bindings declare it.
    unsafe impl UNUserNotificationCenterDelegate for Delegate {
        #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
        fn pressed(
            &self,
            _center: &UNUserNotificationCenter,
            response: &UNNotificationResponse,
            done: &DynBlock<dyn Fn()>,
        ) {
            (self.ivars().heard)(Press {
                key: response.notification().request().identifier().to_string(),
                action: response.actionIdentifier().to_string(),
                text: response
                    .downcast_ref::<UNTextInputNotificationResponse>()
                    .map(|written| written.userText().to_string()),
            });
            done.call(());
        }
    }
);

impl Delegate {
    fn new(heard: Heard) -> Retained<Self> {
        let this = Self::alloc().set_ivars(Clicks { heard });
        // SAFETY: `init` is NSObject's designated initializer, called once on a fresh allocation.
        unsafe { msg_send![super(this), init] }
    }
}

/// Tells `heard` each press of the person's on the app's notices. The center is the
/// app's only where it runs as its bundle; the caller asks only then.
pub fn follow_clicks(center: &UNUserNotificationCenter, heard: Heard) {
    let delegate = Delegate::new(heard);
    center.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
    // The center keeps its delegate weakly: this one is kept for the app's whole life.
    std::mem::forget(delegate);
}
