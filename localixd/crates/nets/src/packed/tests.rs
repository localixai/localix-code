//! Weights of a few bits held to the same weights as real numbers.

use super::*;
use crate::kernels::placed;

fn near(is: &[f32], wanted: &[f32], off: f32) {
    for (is, wanted) in is.iter().zip(wanted) {
        assert!((is - wanted).abs() < off, "{is} is not {wanted}");
    }
}

/// Weights that are all different, `lie` as asked, and the same as real numbers.
fn some(lie: Lie) -> (Packed, Vec<f32>) {
    let count = lie.rows * lie.padded();
    let codes: Vec<u8> = (0..count)
        .map(|at| u8::try_from(at * 7 % 16).unwrap())
        .collect();
    let steps: Vec<f32> = (0..count / lie.few)
        .map(|at| 0.01 * f32::from(u8::try_from(at % 5 + 1).unwrap()))
        .collect();
    let raw: Vec<u8> = if lie.halves {
        codes.chunks(2).map(|two| two[0] | two[1] << 4).collect()
    } else {
        codes.iter().map(|code| code.wrapping_sub(8)).collect()
    };
    let long = raw.len();
    let held = Held::read(&raw[..], long).unwrap();
    let mut real = Vec::new();
    for row in 0..lie.rows {
        for at in 0..lie.long {
            let place = row * lie.padded() + at;
            real.push((f32::from(codes[place]) - 8.0) * steps[place / lie.few]);
        }
    }
    (Packed::new(&held, 0..long, lie, steps).unwrap(), real)
}

#[test]
fn rows_multiplied_in_a_few_bits_are_those_of_the_real_weights() {
    for (rows, long, few, halves) in [
        (300, 192, 64, true),
        (16, 48, 64, true),
        (5, 33, 64, true),
        (130, 72, 36, false),
        (1, 18, 9, false),
    ] {
        let lie = Lie {
            rows,
            long,
            few,
            halves,
        };
        let (packed, real) = some(lie);
        assert_eq!(packed.all(), real);
        let sound: Vec<f32> = (0..7 * long)
            .map(|at| f32::from(u8::try_from(at * 31 % 251).unwrap()) / 125.0 - 1.0)
            .collect();
        let (mut out, mut true_) = (vec![0.0; 7 * rows], vec![0.0; 7 * rows]);
        packed.times(&sound, &mut out, 0.0);
        packed.times(&sound, &mut out, 1.0);
        placed(&sound, &real, (&mut true_, 0.0), (long, rows));
        for (is, wanted) in out.iter().zip(&true_) {
            assert!(
                (is - 2.0 * wanted).abs() < 2e-4,
                "{is} is not {wanted} twice"
            );
        }
    }
}

/// They are rounded to a hundred and twenty-seventh of the largest, and each weight here is a tenth at most.
#[test]
fn a_few_rows_by_weights_of_a_byte_are_near_those_of_the_real_weights() {
    for (rows, long) in [(300, 512), (5, 33), (1, 700)] {
        let lie = Lie {
            rows,
            long,
            few: long,
            halves: false,
        };
        let (packed, real) = some(lie);
        for high in [1, 3, 4, 8] {
            let sound: Vec<f32> = (0..high * long)
                .map(|at| f32::from(u8::try_from(at * 31 % 251).unwrap()) / 125.0 - 1.0)
                .collect();
            let (mut out, mut true_) = (vec![1.0; high * rows], vec![1.0; high * rows]);
            packed.times(&sound, &mut out, 1.0);
            placed(&sound, &real, (&mut true_, 1.0), (long, rows));
            near(&out, &true_, 0.2);
        }
        let last = packed.chosen(&[rows - 1]).unwrap();
        assert_eq!(last.all(), real[(rows - 1) * long..]);
        assert!(packed.chosen(&[rows]).is_none());
    }
}

#[test]
fn rows_multiplied_the_other_way_are_those_of_the_real_weights() {
    let lie = Lie {
        rows: 150,
        long: 70,
        few: 64,
        halves: true,
    };
    let (packed, real) = some(lie);
    let sound: Vec<f32> = (0..3 * 150)
        .map(|at| f32::from(u8::try_from(at * 31 % 251).unwrap()) / 125.0 - 1.0)
        .collect();
    let mut out = vec![1.0; 3 * 70];
    packed.back(&sound, &mut out);
    let mut true_ = vec![0.0; 3 * 70];
    crate::kernels::product(&sound, &real, &mut true_, (150, 70));
    for (is, wanted) in out.iter().zip(&true_) {
        assert!(
            (is - 1.0 - wanted).abs() < 1e-4,
            "{is} is not {wanted} and one"
        );
    }
}

#[test]
fn weights_that_are_fewer_than_said_are_refused() {
    let held = Held::read(&[0; 64][..], 64).unwrap();
    let lie = Lie {
        rows: 2,
        long: 60,
        few: 64,
        halves: true,
    };
    let new = |at: Range<usize>, steps| Packed::new(&held, at, lie, vec![1.0; steps]);
    assert!(new(0..64, 2).is_ok());
    for (at, steps) in [(0..63, 2), (1..65, 2), (0..64, 1)] {
        assert_eq!(new(at, steps).unwrap_err(), Unlike);
    }
}

/// Few rows go another way than many: neither keeps anything of what it is told to keep nothing of.
#[test]
fn what_is_not_kept_leaves_nothing_behind() {
    let lie = Lie {
        rows: 3,
        long: 4,
        few: 4,
        halves: false,
    };
    let (packed, _) = some(lie);
    for high in [1, 4, FEW, FEW + 1] {
        let rows = vec![1.0; high * 4];
        let mut out = vec![f32::NAN; high * 3];
        packed.times(&rows, &mut out, 0.0);
        assert!(out.iter().all(|one| one.is_finite()), "{high}");
    }
}
