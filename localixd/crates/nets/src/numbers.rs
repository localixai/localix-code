//! Whole numbers as real ones and back, long ones as short ones, and the curves that are not a plain sum or product
//! (`numbers/curves.rs`). Written so that the compiler works them out many at a time.

mod curves;

pub use curves::{bend, erf, exp, ln, rounded, shares, sigmoid, sum, tanh};

/// `a` by `b` and `c` more. In one step where the processor surely has it; elsewhere in two, for the one step would be a call
/// of the library's for every number.
#[must_use]
#[inline]
pub fn more(a: f32, b: f32, c: f32) -> f32 {
    if cfg!(any(target_arch = "aarch64", target_feature = "fma")) {
        a.mul_add(b, c)
    } else {
        a * b + c
    }
}

/// `n` as a real number; past 24 bits the nearest there is.
#[must_use]
pub fn real(n: i64) -> f32 {
    let bytes = n.unsigned_abs().to_le_bytes();
    let whole = bytes.as_chunks().0.iter().rev().fold(0.0, |sum, two| {
        more(sum, 65_536.0, f32::from(u16::from_le_bytes(*two)))
    });
    if n < 0 { -whole } else { whole }
}

/// `n` as a real number.
#[must_use]
pub fn count(n: usize) -> f32 {
    real(i64::try_from(n).unwrap_or(i64::MAX))
}

/// `x` without what is after its point; what no whole number is near is nought.
#[must_use]
pub fn whole(x: f32) -> i64 {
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
#[must_use]
pub fn half(bits: u16) -> f32 {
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

/// The nearest number of thirty-two bits to `x`; one too small for them is nought, one too large has no end.
#[must_use]
pub fn short(x: f64) -> f32 {
    /// What the powers of the two kinds are counted from is so far apart.
    const APART: u64 = 1023 - 127;
    let bits = x.to_bits();
    let (sign, rest) = (bits >> 63 << 31, bits & (u64::MAX >> 1));
    let near = (rest + (1 << 28)) >> 29;
    let size = match (near >> 23).checked_sub(APART) {
        None | Some(0) => 0,
        Some(power @ 1..=254) => power << 23 | near & 0x7f_ffff,
        // What is no number stays none.
        Some(_) if x.is_nan() => 0x1ff << 22,
        Some(_) => 0xff << 23,
    };
    u32::try_from(sign | size).map_or(0.0, f32::from_bits)
}

/// The nearest number of sixteen bits to `x`: nought for one below it and for what is no number, past the largest the largest.
#[must_use]
pub fn halved(x: f32) -> u16 {
    const LARGEST: u16 = 0x7bff;
    // Its power counted from the other nought, so what the shorter number has stands in the higher bits, the smallest ones too.
    let bits = (x.max(0.0).abs() * f32::from_bits(0x0780_0000)).to_bits();
    let near = (bits + 0xfff + (bits >> 13 & 1)) >> 13;
    u16::try_from(near).map_or(LARGEST, |near| near.min(LARGEST))
}

/// Added to a small number, it leaves the nearest whole one in the lowest bits.
pub(crate) const NEAREST: f32 = 12_582_912.0;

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
        for (x, bits) in [
            (1.000_488_3, 0x3c00),
            (1.001_464_8, 0x3c02),
            (1e9, 0x7bff),
            (-0.0, 0),
            (-2.0, 0),
            (f32::NAN, 0),
        ] {
            assert_eq!(halved(x), bits, "{x}");
        }
    }

    #[test]
    fn a_long_number_is_the_nearest_short_one() {
        for x in [
            0.0,
            1.0,
            -1.5,
            0.1,
            -0.3,
            1e-30,
            3.4e38,
            1e30,
            std::f64::consts::PI,
            0.999_999_99,
        ] {
            let nearest: f32 = x.to_string().parse().unwrap();
            assert_eq!(short(x).to_bits(), nearest.to_bits(), "{x}");
        }
        assert_eq!([short(1e-60), short(1e60)], [0.0, f32::INFINITY]);
        assert!(short(f64::NAN).is_nan());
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
