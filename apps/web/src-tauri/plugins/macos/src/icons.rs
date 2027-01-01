//! An app's own picture, as the Finder shows it: of one that runs, or, by its id, of one that is installed.

use objc2::AnyThread as _;
use objc2::rc::Retained;
use objc2_app_kit::{
    NSBitmapImageFileType, NSBitmapImageRep, NSCompositingOperation, NSDeviceRGBColorSpace,
    NSGraphicsContext, NSImage, NSWorkspace,
};
use objc2_foundation::{NSDictionary, NSPoint, NSRect, NSSize, NSString};

/// Its side in pixels: twice the points it is drawn at.
const SIDE: isize = 40;

/// The picture of the app with this id (`apps::front`), a PNG; none, there is no such app. On the main thread.
#[must_use]
pub fn of(id: &str) -> Option<Vec<u8>> {
    let image = crate::apps::running(id)
        .and_then(|app| app.icon())
        .or_else(|| installed(id))?;
    png(&image)
}

fn installed(id: &str) -> Option<Retained<NSImage>> {
    let space = NSWorkspace::sharedWorkspace();
    let at = space.URLForApplicationWithBundleIdentifier(&NSString::from_str(id))?;
    Some(space.iconForFile(&*at.path()?))
}

/// The picture drawn small: an icon holds itself in every size up to a thousand points.
fn png(image: &NSImage) -> Option<Vec<u8>> {
    let side = f64::from(i32::try_from(SIDE).ok()?);
    // SAFETY: with no planes given AppKit makes its own, and the rest says an ordinary bitmap of four parts a pixel.
    let bits = unsafe {
        NSBitmapImageRep::initWithBitmapDataPlanes_pixelsWide_pixelsHigh_bitsPerSample_samplesPerPixel_hasAlpha_isPlanar_colorSpaceName_bytesPerRow_bitsPerPixel(
            NSBitmapImageRep::alloc(), std::ptr::null_mut(), SIDE, SIDE, 8, 4, true, false, NSDeviceRGBColorSpace, 0, 0,
        )
    }?;
    let context = NSGraphicsContext::graphicsContextWithBitmapImageRep(&bits)?;
    NSGraphicsContext::saveGraphicsState_class();
    NSGraphicsContext::setCurrentContext(Some(&context));
    image.drawInRect_fromRect_operation_fraction(
        NSRect::new(NSPoint::ZERO, NSSize::new(side, side)),
        NSRect::ZERO,
        NSCompositingOperation::SourceOver,
        1.0,
    );
    NSGraphicsContext::restoreGraphicsState_class();
    // SAFETY: a PNG takes no properties, and is given none.
    let data = unsafe {
        bits.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())
    }?;
    Some(data.to_vec())
}

#[cfg(test)]
mod tests {
    use super::of;

    #[test]
    fn an_app_that_is_installed_has_a_picture_and_no_other() {
        let finder = of("com.apple.finder").unwrap_or_default();
        assert!(finder.starts_with(b"\x89PNG"), "{} bytes", finder.len());
        assert_eq!(of("no.such.app"), None);
    }
}
