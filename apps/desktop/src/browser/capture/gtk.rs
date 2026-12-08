//! The picture on Linux: one the window drew itself (a terminal's), made smaller to `MAX_EDGE`
//! and encoded by gdk-pixbuf, a library the WebView already brings.

use gtk::gdk_pixbuf::{InterpType, Pixbuf};

use super::{QUALITY, Shot, fitted};

/// A picture the window drew itself (a terminal's), whole, made smaller to `MAX_EDGE`, as JPEG.
pub(in super::super) fn drawn(image: &gtk::cairo::ImageSurface) -> Result<Shot, String> {
    let (width, height) = (image.width().max(1), image.height().max(1));
    let pixbuf = gtk::gdk::pixbuf_get_from_surface(image, 0, 0, width, height)
        .ok_or("the picture could not be read")?;
    let (fit_w, fit_h) = fitted(f64::from(pixbuf.width()), f64::from(pixbuf.height()));
    let small: Pixbuf = pixbuf
        .scale_simple(
            pixels(fit_w).max(1),
            pixels(fit_h).max(1),
            InterpType::Bilinear,
        )
        .ok_or("the picture could not be made smaller")?;
    let quality = format!("{}", pixels(QUALITY * 100.0));
    let jpeg = small
        .save_to_bufferv("jpeg", &[("quality", quality.as_str())])
        .map_err(|error| format!("the picture could not be encoded as JPEG: {error}"))?;
    Ok(Shot {
        jpeg,
        width: u32::try_from(small.width()).unwrap_or(0),
        height: u32::try_from(small.height()).unwrap_or(0),
    })
}

/// A length in whole pixels.
#[expect(
    clippy::cast_possible_truncation,
    reason = "a picture's side is far below i32::MAX, and rounded first"
)]
fn pixels(value: f64) -> i32 {
    value.round() as i32
}
