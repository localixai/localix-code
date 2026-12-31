//! Whole numbers as real ones and back, and the curves that are not a plain sum or product. Written so that the compiler works
//! them out many at a time.

/// `n` as a real number; past 24 bits the nearest there is.
pub(crate) fn real(n: i64) -> f32 {
    let bytes = n.unsigned_abs().to_le_bytes();
    let whole = bytes.as_chunks().0.iter().rev().fold(0.0, |sum: f32, two| {
        sum.mul_add(65_536.0, f32::from(u16::from_le_bytes(*two)))
    });
    if n < 0 { -whole } else { whole }
}

/// `n` as a real number.
pub(crate) fn count(n: usize) -> f32 {
    real(i64::try_from(n).unwrap_or(i64::MAX))
}

/// `x` without what is after its point; what no whole number is near is nought.
pub(crate) fn whole(x: f32) -> i64 {
    let bits = x.abs().to_bits();
    let (power, part) = (bits >> 23, i64::from(bits & 0x7f_ffff | 0x80_0000));
    let size = match power {
        127..150 => part >> (150 - power),
        150..190 => part << (power - 150),
        _ => 0,
    };
    if x < 0.0 { -size } else { size }
}

/// A real number of sixteen bits.
pub(crate) fn half(bits: u16) -> f32 {
    let bits = u32::from(bits);
    let (sign, rest) = ((bits & 0x8000) << 16, bits & 0x7fff);
    // The same number once its power counts from another nought; the smallest ones have no power of their own.
    let size = f32::from_bits((rest << 13) + 0x3800_0000);
    let size = match rest >> 10 {
        0 => f32::from_bits((rest << 13) + 0x3880_0000) - f32::from_bits(0x3880_0000),
        31 => f32::from_bits(size.to_bits() + 0x3800_0000),
        _ => size,
    };
    f32::from_bits(size.to_bits() | sign)
}

/// The nearest number of sixteen bits to `x`, which is not below nought; past the largest, the largest.
pub(crate) fn halved(x: f32) -> u16 {
    const LARGEST: u16 = 0x7bff;
    // Its power counted from the other nought, so what the shorter number has stands in the higher bits, the smallest ones too.
    let bits = (x * f32::from_bits(0x0780_0000)).to_bits();
    let near = (bits + 0xfff + (bits >> 13 & 1)) >> 13;
    u16::try_from(near).map_or(LARGEST, |near| near.min(LARGEST))
}

/// `p` at `x`, its highest power first.
fn at<const N: usize>(p: [f32; N], x: f32) -> f32 {
    p.into_iter().fold(0.0, |sum: f32, p| sum.mul_add(x, p))
}

/// The error function, to seven figures: fitted to the true one inside of one, and outside to the logarithm of what is left.
pub(crate) fn erf(x: f32) -> f32 {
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
pub(crate) fn bend(x: f32) -> f32 {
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
pub(crate) fn exp(x: f32) -> f32 {
    /// Added to a small number, it leaves the nearest whole one in the lowest bits.
    const NEAREST: f32 = 12_582_912.0;
    let x = x.clamp(-87.0, 88.0);
    let held = x.mul_add(std::f32::consts::LOG2_E, NEAREST);
    let rest = (held - NEAREST).mul_add(-std::f32::consts::LN_2, x);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_number_of_sixteen_bits_is_the_same_in_thirty_two() {
        for (bits, x) in [
            (0, 0.0),
            (0x3c00, 1.0),
            (0xc000, -2.0),
            (0x3555, 0.333_251_95),
            (1, 5.960_464_5e-8),
            (0x7bff, 65_504.0),
            (0x7c00, f32::INFINITY),
        ] {
            assert_eq!(half(bits).to_bits(), f32::to_bits(x), "{bits:x}");
        }
        for bits in 0..0x7c00 {
            assert_eq!(halved(half(bits)), bits);
        }
        // Between two, the one that is even; past the last, the last.
        for (x, bits) in [(1.000_488_3, 0x3c00), (1.001_464_8, 0x3c02), (1e9, 0x7bff)] {
            assert_eq!(halved(x), bits, "{x}");
        }
    }

    #[test]
    fn a_whole_number_is_the_same_as_a_real_one_and_back() {
        for n in [
            0,
            1,
            -1,
            7,
            -300,
            65_535,
            65_536,
            16_777_216,
            -8_388_607,
            1 << 40,
        ] {
            assert_eq!(whole(real(n)), n);
        }
        for (x, n) in [
            (0.99, 0),
            (-1.99, -1),
            (2.5, 2),
            (8_388_607.5, 8_388_607),
            (f32::NAN, 0),
        ] {
            assert_eq!(whole(x), n, "{x}");
        }
    }
}
