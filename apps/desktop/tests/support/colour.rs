//! How far apart two pixels look: CIE76 over L*a*b*, the measure the terminal's pixel tests
//! hold a picture to.

/// CIE L*a*b* of an sRGB colour.
fn lab(rgb: [u8; 3]) -> [f64; 3] {
    let linear = |c: u8| {
        let c = f64::from(c) / 255.0;
        if c <= 0.04045 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    };
    let [r, g, b] = rgb.map(linear);
    let x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
    let y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
    let f = |t: f64| {
        if t > 0.008856 {
            t.cbrt()
        } else {
            7.787 * t + 16.0 / 116.0
        }
    };
    let (fx, fy, fz) = (f(x), f(y), f(z));
    [116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz)]
}

/// How far two premultiplied pixels are apart, as seen over black (alpha counts as lightness).
pub(crate) fn delta(a: &[u8], b: &[u8]) -> f64 {
    let (la, lb) = (lab([a[0], a[1], a[2]]), lab([b[0], b[1], b[2]]));
    let colour = la
        .iter()
        .zip(lb)
        .map(|(x, y)| (x - y).powi(2))
        .sum::<f64>()
        .sqrt();
    colour.max((f64::from(a[3]) - f64::from(b[3])).abs() * 100.0 / 255.0)
}
