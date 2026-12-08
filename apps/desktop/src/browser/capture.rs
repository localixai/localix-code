//! A picture the window drew itself (a terminal's view), as JPEG for an agent; and the
//! CoreGraphics shapes the AppKit code shares.

#[cfg(target_os = "macos")]
use std::sync::mpsc::SyncSender;

#[cfg(target_os = "linux")]
mod gtk;
#[cfg(target_os = "macos")]
mod jpeg;

/// The long side of a picture made smaller, in pixels.
pub(super) const MAX_EDGE: f64 = 1280.0;
/// JPEG quality: text stays legible, a whole window stays near 150 KB.
#[cfg_attr(
    not(any(target_os = "macos", target_os = "linux")),
    expect(dead_code, reason = "the window's picture is taken on macOS and Linux")
)]
const QUALITY: f64 = 0.7;

/// An encoded picture.
#[derive(Debug, Clone)]
pub struct Shot {
    pub jpeg: Vec<u8>,
    pub width: u32,
    pub height: u32,
}

/// The size to draw `width`×`height` at so its long side is at most `MAX_EDGE`.
#[cfg_attr(
    not(any(target_os = "linux", test)),
    expect(
        dead_code,
        reason = "Linux makes its pictures smaller; its tests use it everywhere"
    )
)]
pub(super) fn fitted(width: f64, height: f64) -> (f64, f64) {
    let scale = (MAX_EDGE / width.max(height)).min(1.0);
    ((width * scale).round(), (height * scale).round())
}

/// A picture the window drew itself (a terminal's view), as JPEG on the window's ground: encoded
/// on a thread of its own, the answer sent to `reply`.
#[cfg(target_os = "macos")]
pub(super) fn drawn(image: &objc2_core_graphics::CGImage, reply: SyncSender<Result<Shot, String>>) {
    let picture = jpeg::drawn(image);
    let failed = reply.clone();
    let spawned = std::thread::Builder::new()
        .name("desk-picture".into())
        .spawn(move || drop(reply.send(picture.encode())));
    if let Err(why) = spawned {
        drop(failed.send(Err(format!("the picture was not encoded: {why}"))));
    }
}

/// A picture the window drew itself (a terminal's), sent to `reply` as JPEG: encoded here, on
/// GTK's thread, where its libraries are used.
#[cfg(target_os = "linux")]
#[expect(
    clippy::needless_pass_by_value,
    reason = "one signature on every system: macOS hands the reply to a thread of its own"
)]
pub(super) fn drawn(
    image: &::gtk::cairo::ImageSurface,
    reply: std::sync::mpsc::SyncSender<Result<Shot, String>>,
) {
    let _ = reply.send(gtk::drawn(image));
}

#[cfg(target_os = "macos")]
#[repr(C)]
#[derive(Clone, Copy)]
pub(super) struct CGPoint {
    pub x: f64,
    pub y: f64,
}

#[cfg(target_os = "macos")]
#[repr(C)]
#[derive(Clone, Copy)]
pub(super) struct CGSize {
    pub width: f64,
    pub height: f64,
}

#[cfg(target_os = "macos")]
#[repr(C)]
#[derive(Clone, Copy)]
pub(super) struct CGRect {
    pub origin: CGPoint,
    pub size: CGSize,
}

#[cfg(target_os = "macos")]
mod encoding {
    use objc2::{Encode, Encoding, RefEncode};

    use super::{CGPoint, CGRect, CGSize};

    // SAFETY: `CGPoint` is `repr(C)`, two f64s, as the encoding says.
    unsafe impl Encode for CGPoint {
        const ENCODING: Encoding = Encoding::Struct("CGPoint", &[f64::ENCODING, f64::ENCODING]);
    }
    // SAFETY: `CGSize` is `repr(C)`, two f64s, as the encoding says.
    unsafe impl Encode for CGSize {
        const ENCODING: Encoding = Encoding::Struct("CGSize", &[f64::ENCODING, f64::ENCODING]);
    }
    // SAFETY: `CGRect` is `repr(C)`, a `CGPoint` then a `CGSize`, as the encoding says.
    unsafe impl Encode for CGRect {
        const ENCODING: Encoding =
            Encoding::Struct("CGRect", &[CGPoint::ENCODING, CGSize::ENCODING]);
    }
    // SAFETY: a pointer to a `CGRect`, as the encoding says (an image's proposed rect).
    unsafe impl RefEncode for CGRect {
        const ENCODING_REF: Encoding = Encoding::Pointer(&Self::ENCODING);
    }
}

#[cfg(test)]
#[path = "capture_tests.rs"]
mod tests;
