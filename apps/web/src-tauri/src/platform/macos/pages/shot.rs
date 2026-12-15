//! A picture of a page as the agent's hands ask it (TERM-136), the shell's pure part: the area of
//! the page's view to draw (an element's box in CSS pixels, as the probe's `locate` says it, taken
//! to the view's points at the page's zoom and kept inside the view), how wide to draw it so its
//! longest edge is at most 1440 pixels, and the JPEG written at the best quality that keeps it
//! within 500 KB, base64 as the tool's answer carries a picture.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde::{Deserialize, Serialize};

/// The longest edge a picture has, in pixels.
pub(crate) const MOST_EDGE: f64 = 1440.0;
/// The bytes a picture aims to stay within.
pub(crate) const MOST_BYTES: usize = 500 * 1024;
/// The JPEG qualities tried, best first: the first within `MOST_BYTES` is kept, else the last.
const QUALITIES: [f64; 4] = [0.8, 0.65, 0.5, 0.35];

/// A rectangle: CSS pixels of the page's viewport as asked, points of its view once taken there.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub(crate) struct Rect {
    pub(crate) x: f64,
    pub(crate) y: f64,
    pub(crate) width: f64,
    pub(crate) height: f64,
}

/// A picture as the tool's answer carries it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Shot {
    pub(crate) data: String,
    pub(crate) mime_type: String,
    pub(crate) width: u32,
    pub(crate) height: u32,
}

/// What a picture came to: the picture, or why there is none.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Shooting {
    Shot(Shot),
    Error(String),
}

/// The area of the view (`view`, its width and height in points) an element's box `css` covers
/// at `zoom` points per CSS pixel, cut to the view; none asked, the whole view. An area with
/// nothing in sight is refused.
pub(crate) fn area_of(css: Option<Rect>, zoom: f64, view: (f64, f64)) -> Result<Rect, String> {
    let whole = Rect {
        x: 0.0,
        y: 0.0,
        width: view.0,
        height: view.1,
    };
    let Some(css) = css else {
        return Ok(whole);
    };
    let sides = [css.x, css.y, css.width, css.height];
    if !sides.iter().all(|side| side.is_finite()) {
        return Err("the element's box is no box".to_owned());
    }
    let zoom = if zoom.is_finite() && zoom > 0.0 {
        zoom
    } else {
        1.0
    };
    let left = (css.x * zoom).max(0.0);
    let top = (css.y * zoom).max(0.0);
    let right = ((css.x + css.width) * zoom).min(view.0);
    let bottom = ((css.y + css.height) * zoom).min(view.1);
    if right - left < 1.0 || bottom - top < 1.0 {
        return Err("the element is not in sight in the page's view".to_owned());
    }
    Ok(Rect {
        x: left,
        y: top,
        width: right - left,
        height: bottom - top,
    })
}

/// How many points wide `area` is drawn so that, at `scale` pixels a point, its longest edge is
/// at most `MOST_EDGE` pixels.
pub(crate) fn width_for(area: Rect, scale: f64) -> f64 {
    let scale = if scale.is_finite() && scale > 0.0 {
        scale
    } else {
        1.0
    };
    let longest = area.width.max(area.height) * scale;
    if longest <= MOST_EDGE {
        area.width
    } else {
        area.width * MOST_EDGE / longest
    }
}

/// The JPEG `encode` writes at the best quality within `MOST_BYTES`, else at the lowest tried;
/// none when it writes none.
pub(crate) fn fitted(encode: impl Fn(f64) -> Option<Vec<u8>>) -> Option<Vec<u8>> {
    let mut last = None;
    for quality in QUALITIES {
        let bytes = encode(quality)?;
        if bytes.len() <= MOST_BYTES {
            return Some(bytes);
        }
        last = Some(bytes);
    }
    last
}

/// The picture of `jpeg`, `pixels` wide and high, as the tool's answer carries it.
pub(crate) fn shot_of(jpeg: &[u8], pixels: (u32, u32)) -> Shot {
    Shot {
        data: STANDARD.encode(jpeg),
        mime_type: "image/jpeg".to_owned(),
        width: pixels.0,
        height: pixels.1,
    }
}

#[cfg(test)]
#[path = "shot_tests.rs"]
mod tests;
