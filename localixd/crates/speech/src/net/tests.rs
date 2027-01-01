//! Steps as a damaged or a hostile file has them: each is an error, never a panic, a guess or memory nothing was given for.

use std::collections::HashMap;

use super::steps::{make, split};
use super::*;

/// A step that `does` something, told `told`, and gives as many as `gives`.
fn step(does: &str, told: &[(&str, Told)], gives: usize) -> Step {
    Step {
        does: does.to_owned(),
        takes: Vec::new(),
        gives: vec!["out".to_owned(); gives],
        told: told
            .iter()
            .map(|(name, is)| ((*name).to_owned(), is.clone()))
            .collect::<HashMap<_, _>>(),
    }
}

fn done(does: &str, told: &[(&str, Told)], takes: &[Tensor]) -> Made {
    let step = step(does, told, 1);
    let takes = takes.iter().map(Some).collect();
    make(&Now { step: &step, takes })
}

fn reals(dims: &[usize]) -> Tensor {
    let count = dims.iter().product::<usize>();
    let all = (0..count).map(|at| localixd_nets::numbers::count(at + 1));
    Tensor::real(dims.to_vec(), all.collect())
}

fn wholes(all: &[i64]) -> Tensor {
    Tensor::whole(vec![all.len()], all.to_vec())
}

#[test]
fn a_side_there_is_not_is_an_error() {
    let a = || reals(&[2, 4, 6]);
    let along = |side| [("axis", Told::Whole(side))];
    for side in [3, -4, i64::MIN, i64::MAX] {
        for (does, more) in [("Concat", a()), ("Gather", wholes(&[0]))] {
            assert!(done(does, &along(side), &[a(), more]).is_err(), "{does}");
        }
        let one = || wholes(&[side]);
        assert!(done("Slice", &[], &[a(), wholes(&[0]), wholes(&[1]), one()]).is_err());
        assert!(done("ReduceSum", &[], &[a(), one()]).is_err());
        assert!(done("Squeeze", &[], &[a(), one()]).is_err());
        let order = Told::Wholes(vec![0, 1, side]);
        assert!(done("Transpose", &[("perm", order)], &[a()]).is_err());
        let two = step("Split", &along(side), 2);
        let takes = [a()];
        let takes = takes.iter().map(Some).collect();
        assert!(split(&Now { step: &two, takes }).is_err());
    }
    // One past the last is a side to put there, and no further.
    let put = |side| done("Unsqueeze", &[], &[a(), wholes(&[side])]).map(|is| is.dims);
    assert_eq!(put(3), Ok(vec![2, 4, 6, 1]));
    assert!(put(4).is_err());
    let twice = Told::Wholes(vec![0, 1, 1]);
    assert!(done("Transpose", &[("perm", twice)], &[a()]).is_err());
    assert!(done("Concat", &along(0), &[a(), reals(&[2, 4])]).is_err());
}

#[test]
fn what_is_of_no_size_or_of_another_is_an_error() {
    let a = || reals(&[1, 2, 4]);
    let taught = |many| vec![a(), reals(&[many]), reals(&[2]), reals(&[2]), reals(&[2])];
    assert!(done("BatchNormalization", &[], &taught(2)).is_ok());
    assert!(done("BatchNormalization", &[], &taught(1)).is_err());
    assert!(done("LayerNormalization", &[], &[a(), reals(&[0]), reals(&[0])]).is_err());
    assert!(done("Conv", &[], &[a(), reals(&[3, 2, 1])]).is_ok());
    for weights in [[3, 2, 0], [3, 1, 1], [3, 2, 5]] {
        assert!(
            done("Conv", &[], &[a(), reals(&weights)]).is_err(),
            "{weights:?}"
        );
    }
    assert!(done("Conv", &[], &[a(), reals(&[3, 2, 1]), reals(&[2])]).is_err());
    let by = |step| {
        [
            a(),
            wholes(&[0]),
            wholes(&[4]),
            wholes(&[2]),
            wholes(&[step]),
        ]
    };
    assert!(done("Slice", &[], &by(0)).is_err());
    let far = done("Slice", &[], &by(i64::MAX)).unwrap();
    assert_eq!(far.dims, [1, 2, 1]);
    let nothing = step("Split", &[], 0);
    let takes = [a()];
    let takes = takes.iter().map(Some).collect();
    assert!(
        split(&Now {
            step: &nothing,
            takes
        })
        .is_err()
    );
    // An input that is there and holds nothing is one left out.
    let none = || reals(&[0]);
    assert_eq!(
        done("Clip", &[], &[a(), none(), none()]).unwrap().count(),
        8
    );
    let pads = wholes(&[0, 0, 1, 0, 0, 0]);
    assert_eq!(
        done("Pad", &[], &[a(), pads, none()]).unwrap().dims,
        [1, 2, 5]
    );
    let empty = done("MatMul", &[], &[reals(&[2, 3]), reals(&[3, 0])]).unwrap();
    assert_eq!(empty.dims, [2, 0]);
}

/// S6: a file of a few bytes may not ask for the machine's memory, nor for so much that the count of it goes round.
#[test]
fn more_numbers_than_a_net_has_are_not_asked_for() {
    let much = 1 << 32;
    assert!(done("ConstantOfShape", &[], &[wholes(&[much, much])]).is_err());
    let one = || reals(&[1, 1]);
    for does in ["Expand", "Reshape", "Tile"] {
        assert!(
            done(does, &[], &[one(), wholes(&[much, much])]).is_err(),
            "{does}"
        );
    }
    let pads = wholes(&[0, 0, i64::MAX, i64::MAX]);
    assert!(done("Pad", &[], &[one(), pads]).is_err());
    // Nor is a list made of as many times nothing, or a number for each of as many places that hold none.
    let none = || reals(&[0]);
    let nothing = done("Tile", &[], &[none(), wholes(&[1 << 26])]).unwrap();
    assert_eq!((nothing.dims, nothing.data.len()), (vec![0], 0));
    let wide = Tensor::real(vec![0, 1 << 34], Vec::new());
    assert!(done("ReduceSum", &[], &[wide, wholes(&[0])]).is_err());
    let shape = wholes(&[0, much, much]);
    assert!(done("ConstantOfShape", &[], &[shape]).is_err());
    assert!(done("ConstantOfShape", &[], &[wholes(&[1; 100])]).is_err());
}

/// Each step may give no more than a net has, and so may a hundred of them: what they hold together is counted too.
#[test]
fn many_steps_hold_no_more_together_than_a_net_does() {
    let step = |takes: &[&str], does: &str, gives: &str| Step {
        takes: takes.iter().map(ToString::to_string).collect(),
        gives: vec![gives.to_owned()],
        ..step(does, &[], 0)
    };
    let steps = vec![
        step(&["shape"], "ConstantOfShape", "a"),
        step(&["shape"], "ConstantOfShape", "b"),
        step(&["a"], "Exp", "c"),
        step(&["b", "c"], "Add", "out"),
    ];
    // `a` is let go of once `c` is made of it.
    let done = vec![
        vec![],
        vec!["shape".to_owned()],
        vec!["a".to_owned()],
        Vec::new(),
    ];
    let net = Net {
        steps,
        taught: HashMap::new(),
        out: "out".to_owned(),
        done,
    };
    let of = |most| net.within(most, [("shape", wholes(&[10, 10]))]);
    assert_eq!(of(300).unwrap().dims, [10, 10]);
    assert!(of(299).is_err());
}

/// The second table lies as it is unless the step says that it is turned.
#[test]
fn rows_by_columns_are_turned_where_the_step_says_so_alone() {
    let given = [
        reals(&[1, 2]),
        reals(&[2, 2]),
        Tensor::real(vec![1], vec![0.0]),
    ];
    let made = |told: &[(&str, Told)]| {
        done("Gemm", told, &given).map(|is| is.reals().map(<[f32]>::to_vec))
    };
    // [1 2] by [1 2; 3 4].
    assert_eq!(made(&[]), Ok(Ok(vec![7.0, 10.0])));
    assert_eq!(made(&[("transB", Told::Whole(1))]), Ok(Ok(vec![5.0, 11.0])));
    assert!(made(&[("alpha", Told::Real(0.5))]).is_err());
}

/// S7: the signs of a text are an input like any other, so no step that fails says a number it was given, nor a shape made of them.
#[test]
fn no_step_that_fails_says_what_it_was_given() {
    let signs = || wholes(&[1082, 1083, 1102]);
    let shaped = || reals(&[3, 1082]);
    let sides = [
        ("axis", Told::Whole(0)),
        ("perm", Told::Wholes(vec![0])),
        ("transB", Told::Whole(1)),
    ];
    let steps = [
        "Add",
        "Pow",
        "Equal",
        "Where",
        "Clip",
        "PRelu",
        "Softmax",
        "LayerNormalization",
        "BatchNormalization",
        "MatMul",
        "Gemm",
        "Conv",
        fuse::BLOCK,
        "Cast",
        "Concat",
        "ConstantOfShape",
        "Expand",
        "Gather",
        "Pad",
        "ReduceSum",
        "Reshape",
        "Slice",
        "Squeeze",
        "Tile",
        "Transpose",
        "Unsqueeze",
    ];
    let mut fell = 0;
    for does in steps {
        for first in [signs(), reals(&[2, 3]), reals(&[1, 2, 3]), shaped()] {
            for more in [signs(), shaped(), reals(&[4])] {
                let takes = [
                    first.clone(),
                    more.clone(),
                    more.clone(),
                    more.clone(),
                    more,
                ];
                if let Err(why) = done(does, &sides, &takes) {
                    fell += 1;
                    let why = why.to_string();
                    assert!(
                        !why.contains("108") && !why.contains("1102"),
                        "{does}: {why}"
                    );
                }
            }
        }
    }
    assert!(fell > 100, "{fell}");
}

/// A step of a kind that is computed in another form than the file means would give other numbers, and nobody would know.
#[test]
fn a_form_that_is_not_done_is_refused_as_the_net_is_read() {
    let slope = |dims: &[usize]| HashMap::from([("slope".to_owned(), reals(dims))]);
    let of = |does: &str, told: &[(&str, Told)], taught: &HashMap<String, Tensor>| {
        let takes = vec!["x".to_owned(), "slope".to_owned()];
        forms::known(
            &[Step {
                takes,
                ..step(does, told, 1)
            }],
            taught,
        )
        .is_ok()
    };
    for (dims, is) in [
        (&[1][..], true),
        (&[1, 1], true),
        (&[], true),
        (&[2], false),
        (&[0], false),
    ] {
        assert_eq!(of("PRelu", &[], &slope(dims)), is, "{dims:?}");
    }
    assert!(!of("PRelu", &[], &HashMap::new()), "one that is worked out");
    let none = HashMap::new();
    for (does, name, good, bad) in [
        // Which side the fourth is, is known once the numbers are there.
        ("Softmax", "axis", vec![-1, 3], vec![-2]),
        ("LayerNormalization", "axis", vec![-1, 3], vec![-2]),
        ("ReduceSum", "keepdims", vec![0], vec![1]),
        ("Reshape", "allowzero", vec![0], vec![1]),
    ] {
        let of = |is: &i64| of(does, &[(name, Told::Whole(*is))], &none);
        assert!(good.iter().all(of) && !bad.iter().any(of), "{does}");
    }
    assert!(of("Softmax", &[], &none) && !of("ReduceSum", &[], &none));
    let along = |side| done("Softmax", &[("axis", Told::Whole(side))], &[reals(&[2, 3])]);
    assert!(along(1).is_ok() && along(-1).is_ok());
    assert!(along(0).is_err() && along(2).is_err());
}
