//! The microphone, the one thing the app asks the system's leave for: asked before the page that records asks for itself, since
//! where the person has said no the engine leaves its page's question without any answer.

use block2::RcBlock;
use objc2::runtime::Bool;
use objc2_app_kit::NSWorkspace;
use objc2_av_foundation::{AVCaptureDevice, AVMediaTypeAudio};
use objc2_foundation::{NSString, NSURL};

/// The system's own page of that leave.
const PAGE: &str = "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone";

/// Whether the app may hear it: the system asks the person the first time, and `told` waits for their word. On a thread of the
/// system's own.
pub fn ask(told: Box<dyn Fn(bool) + Send + Sync>) {
    // SAFETY: AVFoundation's static name, valid for the process's lifetime.
    let Some(audio) = (unsafe { AVMediaTypeAudio }) else {
        return told(false);
    };
    let told = RcBlock::new(move |is: Bool| {
        localix_steady::steady(|| told(is.as_bool()));
    });
    // SAFETY: the block keeps what it calls, which may be called on any thread.
    unsafe { AVCaptureDevice::requestAccessForMediaType_completionHandler(audio, &told) };
}

/// Shows where the person lets the app hear it.
pub fn settings() {
    if let Some(page) = NSURL::URLWithString(&NSString::from_str(PAGE)) {
        NSWorkspace::sharedWorkspace().openURL(&page);
    }
}
