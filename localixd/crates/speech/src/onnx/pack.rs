//! A net's file made small on the machine that speaks: its authors' own numbers, 32 bits each, become whole numbers of a few bits
//! and the size of one step for so many of them, said by the format's own steps (`DequantizeLinear`), as `net/packed.rs` reads
//! them. What is written has what this crate reads of a net, and nothing else. No more is held than comes out of it.

use std::io::BufRead;

use super::bytes::Stream;
use super::{Kept, numbers};
use crate::fault::Unspoken;
use crate::tensor::Tensor;
use localixd_nets::numbers::{half, halved, whole};
use localixd_nets::wire::Torn;

/// Fewer numbers than this are not worth it: they stay as they are.
const FEW: usize = 4096;
/// In four bits so many share a step.
const SHARE: usize = 32;

/// How many bits a number is kept in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Bits {
    /// Two numbers to a byte, a step for every 32 of them.
    Four,
    /// One to a byte, a step for each row: for a net whose sound the fewer bits would roughen.
    Eight,
}

/// The format's names of kinds of numbers.
const REAL: u64 = 1;
const WHOLE: u64 = 7;
const HALF: u64 = 10;

fn number(into: &mut Vec<u8>, mut is: u64) {
    while is > 127 {
        into.push(is.to_le_bytes()[0] | 128);
        is >>= 7;
    }
    into.push(is.to_le_bytes()[0]);
}

fn plain(into: &mut Vec<u8>, what: u64, is: u64) {
    number(into, what << 3);
    number(into, is);
}

fn piece(into: &mut Vec<u8>, what: u64, is: &[u8]) {
    number(into, what << 3 | 2);
    number(into, is.len() as u64);
    into.extend_from_slice(is);
}

/// Numbers under a name.
fn table(name: &str, kind: u64, dims: &[usize], raw: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(raw.len() + 64);
    for &side in dims {
        plain(&mut out, 1, side as u64);
    }
    plain(&mut out, 2, kind);
    piece(&mut out, 8, name.as_bytes());
    piece(&mut out, 9, raw);
    out
}

/// A step, told whole numbers.
fn step(does: &str, takes: &[&str], gives: &str, told: &[(&str, u64)]) -> Vec<u8> {
    let mut out = Vec::new();
    for name in takes {
        piece(&mut out, 1, name.as_bytes());
    }
    piece(&mut out, 2, gives.as_bytes());
    piece(&mut out, 4, does.as_bytes());
    for (name, is) in told {
        let mut one = Vec::new();
        piece(&mut one, 1, name.as_bytes());
        plain(&mut one, 3, *is);
        plain(&mut one, 20, 2);
        piece(&mut out, 5, &one);
    }
    out
}

/// A net as it is written.
#[derive(Default)]
struct Written {
    /// The steps that make its numbers whole again.
    first: Vec<u8>,
    steps: Vec<u8>,
    rest: Vec<u8>,
}

impl Written {
    /// Keeps `is`, the numbers `name`, in a few bits each.
    fn few(&mut self, name: &str, is: &Tensor, bits: Bits) -> Result<(), Unspoken> {
        let all = is.reals()?;
        let rows = is.dims.first().copied().unwrap_or(1);
        let long = all.len() / rows;
        let (share, top) = match bits {
            Bits::Four => (SHARE, 7.0),
            Bits::Eight => (long, 127.0),
        };
        let (mut steps, mut few) = (Vec::new(), Vec::with_capacity(all.len()));
        for part in all.chunks_exact(long).flat_map(|row| row.chunks(share)) {
            let most = part.iter().fold(0.0_f32, |most, it| most.max(it.abs()));
            let bits = halved(most / top);
            // Of nothing but noughts any step will do.
            let bits = if bits == 0 { halved(1.0) } else { bits };
            steps.extend(bits.to_le_bytes());
            let by = half(bits);
            few.extend(part.iter().map(|it| {
                let near = (it / by).round_ties_even().clamp(-top, top);
                whole(near).to_le_bytes()[0]
            }));
        }
        let [packed, by, sides, real, flat] =
            [".q", ".s", ".d", ".f", ".w"].map(|it| format!("{name}{it}"));
        let (kind, raw) = match bits {
            Bits::Four => {
                let two = |two: &[u8]| two[0] & 15 | two.get(1).map_or(0, |it| it << 4);
                (22, few.chunks(2).map(two).collect())
            }
            Bits::Eight => (3, few),
        };
        let told: &[(&str, u64)] = match bits {
            Bits::Four => &[("axis", 1), ("block_size", SHARE as u64)],
            Bits::Eight => &[("axis", 0)],
        };
        let of_steps: &[usize] = match bits {
            Bits::Four => &[rows, long.div_ceil(share)],
            Bits::Eight => &[rows],
        };
        let dims: Vec<u8> = is
            .dims
            .iter()
            .flat_map(|&it| (it as u64).to_le_bytes())
            .collect();
        piece(
            &mut self.rest,
            5,
            &table(&packed, kind, &[rows, long], &raw),
        );
        piece(&mut self.rest, 5, &table(&by, HALF, of_steps, &steps));
        piece(
            &mut self.rest,
            5,
            &table(&sides, WHOLE, &[is.dims.len()], &dims),
        );
        for one in [
            step("Cast", &[&by], &real, &[("to", REAL)]),
            step("DequantizeLinear", &[&packed, &real], &flat, told),
            step("Reshape", &[&flat, &sides], name, &[]),
        ] {
            piece(&mut self.first, 1, &one);
        }
        Ok(())
    }
}

/// The net of `from`, its large tables in `bits`.
///
/// # Errors
/// When the file is damaged, or holds numbers of a kind not known here.
pub fn pack(from: impl BufRead, bits: Bits) -> Result<Vec<u8>, Unspoken> {
    let mut model = Stream::new(from);
    let mut out = Written::default();
    while let Some((what, long, _)) = model.next()? {
        if what != 7 {
            model.take(long)?;
            continue;
        }
        let mut left = long;
        while left > 0 {
            let (what, long, said) = model.next()?.ok_or(Torn::Short)?;
            left = left
                .checked_sub(long.saturating_add(said))
                .ok_or(Torn::Short)?;
            let is = model.take(long)?;
            match what {
                1 => piece(&mut out.steps, 1, is),
                5 => match numbers(is)? {
                    (name, Kept::Plain(all)) if all.count() >= FEW && all.reals().is_ok() => {
                        out.few(&name, &all, bits)?;
                    }
                    _ => piece(&mut out.rest, 5, is),
                },
                12 => piece(&mut out.rest, 12, is),
                _ => {}
            }
        }
    }
    let Written { first, steps, rest } = out;
    let mut net = Vec::with_capacity(first.len() + steps.len() + rest.len() + 16);
    number(&mut net, 7 << 3 | 2);
    number(&mut net, (first.len() + steps.len() + rest.len()) as u64);
    net.extend([first, steps, rest].concat());
    Ok(net)
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken expectation is the test's failure"
)]
mod tests {
    use super::*;
    use crate::net::Net;

    /// A net of one step, which gives its table plus what came in.
    fn net(table: &[u8]) -> Vec<u8> {
        let (mut graph, mut model, mut named) = (Vec::new(), Vec::new(), Vec::new());
        piece(&mut graph, 1, &step("Add", &["taught", "came"], "out", &[]));
        piece(&mut graph, 5, table);
        piece(&mut named, 1, b"out");
        piece(&mut graph, 12, &named);
        piece(&mut model, 7, &graph);
        model
    }

    #[test]
    fn a_net_made_small_gives_what_it_gave_within_half_a_step() {
        let all: Vec<f32> = (0_u16..80 * 77)
            .map(|at| (f32::from(at) * 0.37).sin() * f32::from(at % 77) / 77.0)
            .collect();
        let raw: Vec<u8> = all.iter().flat_map(|it| it.to_le_bytes()).collect();
        let whole = net(&table("taught", REAL, &[80, 7, 11], &raw));
        let nought = || [("came", Tensor::real(vec![1], vec![0.0]))];
        assert_eq!(
            Net::read(&whole[..])
                .unwrap()
                .run(nought())
                .unwrap()
                .reals()
                .unwrap(),
            all
        );
        for (bits, size, off) in [(Bits::Four, 6, 0.072), (Bits::Eight, 3, 0.004)] {
            let small = pack(&whole[..], bits).unwrap();
            assert!(
                small.len() * size < whole.len(),
                "{} of {}",
                small.len(),
                whole.len()
            );
            let made = Net::read(&small[..]).unwrap().run(nought()).unwrap();
            assert_eq!(made.dims, [80, 7, 11]);
            for (made, was) in made.reals().unwrap().iter().zip(&all) {
                assert!((made - was).abs() <= off, "{made} for {was} in {bits:?}");
            }
        }
        for end in (0..whole.len()).step_by(499) {
            drop(pack(&whole[..end], Bits::Four));
        }
    }

    #[test]
    fn a_small_table_stays_as_it_is() {
        let raw: Vec<u8> = [0.1_f32, 0.2]
            .iter()
            .flat_map(|it| it.to_le_bytes())
            .collect();
        let whole = net(&table("taught", REAL, &[2], &raw));
        assert_eq!(pack(&whole[..], Bits::Four).unwrap(), whole);
    }
}
