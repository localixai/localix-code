//! The curves between the products of a net, each a short formula fitted to the true one, and the sums of a row.

use super::{NEAREST, more};

/// `p` at `x`, its highest power first.
#[inline]
fn at<const N: usize>(p: [f32; N], x: f32) -> f32 {
    p.into_iter().fold(0.0, |sum, p| more(sum, x, p))
}

/// The error function, to seven figures: fitted to the true one inside of one, and outside to the logarithm of what is left.
#[must_use]
#[inline]
pub fn erf(x: f32) -> f32 {
    let far = x.abs().min(4.0);
    let near = x * at(
        [
            -9.673_591e-6,
            1.126_825_4e-4,
            -8.484_396e-4,
            5.221_053_5e-3,
            -2.686_543_8e-2,
            1.128_378_3e-1,
            -3.761_263_8e-1,
            std::f32::consts::FRAC_2_SQRT_PI,
        ],
        x * x,
    );
    let left = at(
        [
            1.614_061_6e-6,
            -4.559_062_3e-5,
            5.927_695_3e-4,
            -4.740_222_4e-3,
            2.636_471_8e-2,
            -1.099_782e-1,
            -6.319_371e-1,
            -1.130_166_6,
            3.032_13e-4,
        ],
        far,
    );
    if far < 1.0 {
        near
    } else {
        (1.0 - exp(left)).copysign(x)
    }
}

/// The Gaussian unit: a number by the share of a bell that lies below it. One short formula for the whole line, to a millionth,
/// since it is what the nets do most often: the share is a fraction of two polynomials fitted to the true one.
#[must_use]
#[inline]
pub fn bend(x: f32) -> f32 {
    let near = x.clamp(-5.6, 5.6);
    let square = near * near;
    let over = at(
        [
            4.429_377e-8,
            1.271_221_4e-5,
            3.476_271_8e-4,
            9.414_06e-3,
            6.874_528e-2,
            7.978_845e-1,
        ],
        square,
    );
    let under = at(
        [
            1.180_227e-6,
            7.508_915_6e-5,
            1.912_767_9e-3,
            2.893_805_9e-2,
            2.528_251_4e-1,
            1.0,
        ],
        square,
    );
    0.5 * x * (1.0 + near * over / under)
}

/// `e` to the `x`.
#[must_use]
#[inline]
pub fn exp(x: f32) -> f32 {
    let x = x.clamp(-87.0, 88.0);
    let held = more(x, std::f32::consts::LOG2_E, NEAREST);
    let rest = more(held - NEAREST, -std::f32::consts::LN_2, x);
    let part = at(
        [
            1.394_977e-3,
            8.375_961e-3,
            4.166_62e-2,
            1.666_640_5e-1,
            0.5,
            1.0,
            1.0,
        ],
        rest,
    );
    part * f32::from_bits(held.to_bits().wrapping_add(127) << 23)
}

/// The natural logarithm of `x`, which is above nought and no smallest number: its power of two, and a curve fitted to what is
/// left between the root of a half and the root of two.
#[must_use]
#[inline]
pub fn ln(x: f32) -> f32 {
    /// The root of a half.
    const ROOT: u32 = 0x3f35_04f3;
    let bits = x.to_bits().wrapping_sub(ROOT);
    let power = f32::from_bits(
        NEAREST
            .to_bits()
            .wrapping_add_signed(bits.cast_signed() >> 23),
    );
    let part = f32::from_bits((bits & 0x7f_ffff) + ROOT) - 1.0;
    let curve = at(
        [
            8.743_945_5e-2,
            -1.437_733e-1,
            1.494_909_5e-1,
            -1.656_069_6e-1,
            1.995_697_8e-1,
            -2.500_215_5e-1,
            3.333_418_4e-1,
            -4.999_998_8e-1,
            1.0,
        ],
        part,
    );
    more(power - NEAREST, std::f32::consts::LN_2, curve * part)
}

/// The share of one that `x` is worth on the curve from nought to one.
#[must_use]
#[inline]
pub fn sigmoid(x: f32) -> f32 {
    1.0 / (1.0 + exp(-x))
}

/// The curve from minus one to one.
#[must_use]
#[inline]
pub fn tanh(x: f32) -> f32 {
    1.0 - 2.0 / (1.0 + exp(2.0 * x))
}

/// A corner made round: nought far below, `x` far above. What it is off the corner by is a fraction of two polynomials fitted to
/// the true one, to a third of a millionth: it is what the nets that hear do most often after they multiply.
#[must_use]
#[inline]
pub fn rounded(x: f32) -> f32 {
    let far = x.abs().min(16.0);
    let over = at(
        [
            1.766_595_6e-5,
            -9.622_239e-4,
            2.001_8e-2,
            -1.895_735_1e-1,
            std::f32::consts::LN_2,
        ],
        far,
    );
    let under = at(
        [
            1.209_089_3e-4,
            4.553_588_5e-4,
            6.885_648_7e-3,
            4.142_597e-2,
            1.716_751_9e-1,
            4.478_401_5e-1,
            1.0,
        ],
        far,
    );
    x.max(0.0) + over / under
}

/// The numbers of a row as shares of one, each `e` to its power.
pub fn shares(row: &mut [f32]) {
    let most = row.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    for one in row.iter_mut() {
        *one = exp(*one - most);
    }
    let by = 1.0 / sum(row, |one| one);
    for one in row {
        *one *= by;
    }
}

/// The sum of a row, eight numbers side by side, as the processor adds them fastest.
pub fn sum(row: &[f32], of: impl Fn(f32) -> f32) -> f32 {
    let (eights, rest) = row.as_chunks::<8>();
    let mut sums = [0.0; 8];
    for eight in eights {
        for (sum, &one) in sums.iter_mut().zip(eight) {
            *sum += of(one);
        }
    }
    sums.iter().sum::<f32>() + rest.iter().map(|&one| of(one)).sum::<f32>()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_curves_are_the_true_ones_to_a_millionth() {
        let near = |is: f32, wanted: f64| {
            let off = (f64::from(is) - wanted).abs();
            assert!(off <= 1e-6 * wanted.abs().max(1.0), "{is} is not {wanted}");
        };
        for at in -400_i16..=400 {
            let x = f32::from(at) / 20.0;
            let wide = f64::from(x);
            near(sigmoid(x), 1.0 / (1.0 + (-wide).exp()));
            near(tanh(x), wide.tanh());
            near(rounded(x), wide.exp().ln_1p());
            near(ln(x.exp()), f64::from(x.exp()).ln());
        }
        near(ln(1.0), 0.0);
        let mut row = [1.0, 2.0, 3.0];
        shares(&mut row);
        let whole: f64 = [1.0_f64, 2.0, 3.0].iter().map(|x| x.exp()).sum();
        for (is, x) in row.iter().zip([1.0_f64, 2.0, 3.0]) {
            near(*is, x.exp() / whole);
        }
    }
}
