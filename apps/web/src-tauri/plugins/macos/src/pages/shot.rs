//! A picture of a page (TERM-136): what its WebKit view draws, of the whole view or of a rectangle
//! in it, at a width in points, then written as JPEG at a quality the caller picks, so the caller
//! keeps the picture within its bytes. A page out of sight is drawn as it is now: WebKit is not
//! asked to wait for a screen update a hidden view never gets. Every call is on the main thread.

use block2::RcBlock;
use objc2::MainThreadOnly;
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage, NSImageCompressionFactor};
use objc2_foundation::{NSDictionary, NSError, NSNumber};
use objc2_web_kit::WKSnapshotConfiguration;

use super::{Frame, Page, rect};

/// A picture a page's view drew, in pixels, ready to be written as JPEG.
pub struct Snapshot {
    rep: Retained<NSBitmapImageRep>,
}

impl Snapshot {
    /// Its width and height in pixels.
    pub fn pixels(&self) -> (u32, u32) {
        let side = |pixels: isize| u32::try_from(pixels).unwrap_or(0);
        (side(self.rep.pixelsWide()), side(self.rep.pixelsHigh()))
    }

    /// The picture as JPEG at `quality`, from 0 to 1; none when AppKit cannot write it.
    pub fn jpeg(&self, quality: f64) -> Option<Vec<u8>> {
        let value = NSNumber::new_f64(quality.clamp(0.0, 1.0));
        let value: &AnyObject = &value;
        // SAFETY: a key AppKit exports, read on the main thread; it lives for the process.
        let key = unsafe { NSImageCompressionFactor };
        let properties = NSDictionary::from_slices(&[key], &[value]);
        // SAFETY: the properties hold the one key JPEG takes, with an `NSNumber`, as AppKit asks.
        let data = unsafe {
            self.rep
                .representationUsingType_properties(NSBitmapImageFileType::JPEG, &properties)
        }?;
        Some(data.to_vec())
    }
}

/// The pixels of an image WebKit drew.
fn bitmap(image: &NSImage) -> Option<Retained<NSBitmapImageRep>> {
    let tiff = image.TIFFRepresentation()?;
    NSBitmapImageRep::imageRepWithData(&tiff)
}

impl Page {
    /// The page's zoom: points of its view per CSS pixel.
    pub fn zoom(&self) -> f64 {
        // SAFETY: a property read of the page's own view, on the main thread.
        unsafe { self.top().pageZoom() }
    }

    /// The size of the page's view, in points.
    pub fn size(&self) -> (f64, f64) {
        let frame = self.top().frame();
        (frame.size.width, frame.size.height)
    }

    /// How many pixels the window draws a point with (2 on a Retina display); 2 with no window.
    pub fn scale(&self) -> f64 {
        self.slot
            .window()
            .map_or(2.0, |window| window.backingScaleFactor())
    }

    /// A picture of `area` of the page's view (points, its top-left the view's), or of all of it,
    /// drawn `width` points wide; `done` hears it, or why there is none.
    pub fn shoot(
        &self,
        area: Option<Frame>,
        width: f64,
        done: impl Fn(Result<Snapshot, String>) + 'static,
    ) {
        let main = self.top().mtm();
        let shown = !self.slot.isHidden();
        // SAFETY: WebKit's own configuration, made and set on the main thread before it is used.
        let configuration = unsafe {
            let configuration = WKSnapshotConfiguration::new(main);
            if let Some(area) = area {
                configuration.setRect(rect(area));
            }
            configuration.setSnapshotWidth(Some(&NSNumber::new_f64(width)));
            configuration.setAfterScreenUpdates(shown);
            configuration
        };
        let drawn = RcBlock::new(move |image: *mut NSImage, error: *mut NSError| {
            // SAFETY: WebKit hands the completion an image and an error that are each nil or live
            // for the call.
            let (image, error) = unsafe { (image.as_ref(), error.as_ref()) };
            let made = match (image, error) {
                (Some(image), _) => bitmap(image)
                    .map(|rep| Snapshot { rep })
                    .ok_or_else(|| "the page's picture could not be read".to_owned()),
                (None, Some(error)) => Err(error.localizedDescription().to_string()),
                (None, None) => Err("the page drew no picture".to_owned()),
            };
            done(made);
        });
        // SAFETY: a snapshot of the page's own view, on the main thread, with a configuration
        // made here and a completion that lives as long as WebKit keeps it.
        unsafe {
            self.top()
                .takeSnapshotWithConfiguration_completionHandler(Some(&configuration), &drawn);
        }
    }
}
