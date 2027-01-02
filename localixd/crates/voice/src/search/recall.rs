//! What a net remembers of the text it has written: the last few pieces by what each is and how they stand together, and, in
//! some packs, all of them since the beginning.

use localixd_nets::numbers::{more, sigmoid, tanh};

use crate::net::{Damaged, File, Through, Weights};

/// What is remembered of one text.
#[derive(Debug, Clone, Default)]
pub(super) struct Recall {
    /// Its last pieces.
    last: Vec<u32>,
    /// What is kept of all of it: what is told of it, and what is held back.
    long: [Vec<f32>; 2],
    /// What the search goes by.
    pub(super) out: Vec<f32>,
}

/// The weights of remembering.
#[derive(Debug, Clone)]
pub(super) struct Recalls {
    /// A row for each piece.
    pieces: Weights,
    /// How the pieces next to each other stand together: four numbers of each go into one.
    near: Vec<f32>,
    /// How many pieces are looked at, and how many of them at once.
    looks: (usize, usize),
    again: Option<Again>,
    long: Option<Long>,
    /// What tells which language is written; nothing in some packs.
    language: Vec<f32>,
    takes: Through,
}

/// A second look, over what the first made of each few pieces.
#[derive(Debug, Clone)]
struct Again {
    near: (Vec<f32>, Vec<f32>),
    gives: Through,
    takes: Through,
    share: f32,
}

/// What is kept of the whole text, by gates that let in, keep, and let out.
#[derive(Debug, Clone)]
struct Long {
    piece: Through,
    told: Through,
    takes: Through,
    share: f32,
}

impl Recalls {
    pub(super) fn read(file: &File, row: usize, language: usize) -> Result<Self, Damaged> {
        let takes = file.through(
            "joiner.decoder_proj",
            file.long("joiner.decoder_proj.weight")?,
        )?;
        let wide = takes.long();
        if takes.wide() != row || wide % 4 != 0 {
            return Err("its table joiner.decoder_proj.weight is of another width".into());
        }
        let context = file.setting("context", 1..=16)?;
        let second = file.has("decoder.conv2_dw.weight");
        let second = if second {
            file.setting("dec_conv2_k", 2..=context)?
        } else {
            1
        };
        let first = context + 1 - second;
        let one = |name: &str| Ok::<_, Damaged>(file.numbers(name, 1)?[0]);
        // A row for each number that is to come out, or what is asked of the rest would be past the end.
        let of = |name: &str, through: Through, rows: usize| {
            let error = || format!("its table {name} has {} rows, not {rows}", through.wide());
            (through.wide() == rows).then_some(()).ok_or_else(error)?;
            Ok::<_, Damaged>(through)
        };
        let again = (second > 1).then(|| {
            Ok::<_, Damaged>(Again {
                near: (
                    file.numbers("decoder.conv2_dw.weight", wide * second)?,
                    file.numbers("decoder.conv2_dw.bias", wide)?,
                ),
                gives: of(
                    "decoder.conv2_in",
                    file.through("decoder.conv2_in", wide)?,
                    wide,
                )?,
                takes: of(
                    "decoder.conv2_out",
                    file.through("decoder.conv2_out", wide / 2)?,
                    wide,
                )?,
                share: one("decoder.conv2_gate.g")?,
            })
        });
        let long = file.has("decoder.lstm.weight_ih_l0").then(|| {
            let held = file.long("decoder.lstm.weight_hh_l0")?;
            let gates =
                |name: &str, long: usize| of(name, file.table_through(name, long)?, 4 * held);
            let mut piece = gates("decoder.lstm.weight_ih_l0", wide)?;
            piece.shift = file.numbers("decoder.lstm.bias_ih_l0", 4 * held)?;
            let more = file.numbers("decoder.lstm.bias_hh_l0", 4 * held)?;
            piece
                .shift
                .iter_mut()
                .zip(more)
                .for_each(|(to, more)| *to += more);
            Ok::<_, Damaged>(Long {
                piece,
                told: gates("decoder.lstm.weight_hh_l0", held)?,
                takes: of(
                    "decoder.lstm_proj",
                    file.through("decoder.lstm_proj", held)?,
                    wide,
                )?,
                share: one("decoder.lstm_gate_m.g")?,
            })
        });
        let languages = "lang_dec.weight";
        let language = if file.has(languages) {
            file.first(languages, language + 1, wide)?
                .split_off(language * wide)
        } else {
            Vec::new()
        };
        Ok(Self {
            pieces: file.weights("decoder.embedding.weight", wide)?,
            near: file.numbers("decoder.conv.weight", wide * 4 * first)?,
            looks: (context, first),
            again: again.transpose()?,
            long: long.transpose()?,
            language,
            takes,
        })
    }

    /// Before anything is written.
    pub(super) fn nothing(&self) -> Recall {
        let held = self.long.as_ref().map_or(0, |long| long.told.long());
        let mut nothing = Recall {
            last: vec![0; self.looks.0],
            long: [vec![0.0; held], vec![0.0; held]],
            out: Vec::new(),
        };
        // The nets were taught with a silence before every text.
        self.remember(&mut nothing, 0);
        self.told(&mut nothing);
        nothing
    }

    /// The text `before` with `piece` after it.
    pub(super) fn after(&self, before: &Recall, piece: u32) -> Recall {
        let mut now = before.clone();
        now.last.rotate_left(1);
        if let Some(last) = now.last.last_mut() {
            *last = piece;
        }
        self.remember(&mut now, piece);
        self.told(&mut now);
        now
    }

    /// Lets `piece` into what is kept of the whole text.
    fn remember(&self, now: &mut Recall, piece: u32) {
        let Some(long) = &self.long else {
            return;
        };
        let mut gates = long.piece.of(&self.pieces.row(piece), 1);
        let [told, held] = &mut now.long;
        for (to, more) in gates.iter_mut().zip(long.told.of(told, 1)) {
            *to += more;
        }
        let part = held.len();
        for (at, (told, held)) in told.iter_mut().zip(held.iter_mut()).enumerate() {
            let [lets_in, keeps, new, lets_out] = [0, 1, 2, 3].map(|gate| gates[gate * part + at]);
            *held = sigmoid(keeps) * *held + sigmoid(lets_in) * tanh(new);
            *told = sigmoid(lets_out) * tanh(*held);
        }
    }

    /// In how many numbers a text is remembered.
    pub(super) fn wide(&self) -> usize {
        self.takes.long()
    }

    /// What is remembered of a text, before it is told in the language.
    pub(super) fn whole(&self, now: &Recall) -> Vec<f32> {
        let mut sum = self.looked(&now.last);
        if let Some(long) = &self.long {
            for (to, one) in sum.iter_mut().zip(long.takes.of(&now.long[0], 1)) {
                *to = more(long.share, one, *to);
            }
        }
        sum
    }

    /// What the search goes by after this text.
    fn told(&self, now: &mut Recall) {
        let mut sum = self.whole(now);
        for (to, one) in sum.iter_mut().zip(&self.language) {
            *to += one;
        }
        now.out = self.takes.of(&sum, 1);
    }

    /// The last pieces together.
    fn looked(&self, last: &[u32]) -> Vec<f32> {
        let rows: Vec<Vec<f32>> = last.iter().map(|piece| self.pieces.row(*piece)).collect();
        let few = self.looks.1;
        let mut firsts = rows.windows(few).map(|rows| self.together(rows));
        let Some(again) = &self.again else {
            return firsts.next().unwrap_or_default();
        };
        let firsts: Vec<Vec<f32>> = firsts.collect();
        let mut sums = again.near.1.clone();
        for (weights, (at, sum)) in again
            .near
            .0
            .chunks_exact(firsts.len())
            .zip(sums.iter_mut().enumerate())
        {
            for (weight, first) in weights.iter().zip(&firsts) {
                *sum = more(*weight, first[at], *sum);
            }
        }
        let given = again.gives.of(&sums, 1);
        let (ones, gates) = given.split_at(given.len() / 2);
        let bent: Vec<f32> = ones
            .iter()
            .zip(gates)
            .map(|(one, gate)| one * gate * sigmoid(*gate))
            .collect();
        let mut out = firsts.last().cloned().unwrap_or_default();
        for (to, one) in out.iter_mut().zip(again.takes.of(&bent, 1)) {
            *to = more(again.share, one, *to);
        }
        out
    }

    /// A few pieces next to each other as one row, none of it below nought.
    fn together(&self, rows: &[Vec<f32>]) -> Vec<f32> {
        let weights = self.near.chunks_exact(4 * rows.len());
        let sum = |(at, weights): (usize, &[f32])| {
            let four = at / 4 * 4;
            let mut sum = 0.0;
            for (place, weights) in weights.chunks_exact(rows.len()).enumerate() {
                for (weight, row) in weights.iter().zip(rows) {
                    sum = more(*weight, row[four + place], sum);
                }
            }
            sum.max(0.0)
        };
        weights.enumerate().map(sum).collect()
    }
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use super::*;
    use crate::net::made;

    /// A net that remembers a text in four numbers and holds one back, but for the rows of its table `other`.
    fn small(other: &str) -> File {
        let rows = |name: &str, rows: u32| if name == other { 1 } else { rows };
        let table = |name: &'static str, many, long| (name, vec![rows(name, many), long]);
        made(
            &[("context", 2), ("dec_conv2_k", 2)],
            &[
                table("joiner.decoder_proj.weight", 2, 4),
                table("decoder.embedding.weight", 3, 4),
                ("decoder.conv.weight", vec![16]),
                ("decoder.conv2_dw.weight", vec![8]),
                ("decoder.conv2_dw.bias", vec![4]),
                table("decoder.conv2_in.weight", 4, 4),
                table("decoder.conv2_out.weight", 4, 2),
                ("decoder.conv2_gate.g", vec![1]),
                table("decoder.lstm.weight_ih_l0", 4, 4),
                ("decoder.lstm.bias_ih_l0", vec![4]),
                table("decoder.lstm.weight_hh_l0", 4, 1),
                ("decoder.lstm.bias_hh_l0", vec![4]),
                table("decoder.lstm_proj.weight", 4, 1),
                ("decoder.lstm_gate_m.g", vec![1]),
            ],
        )
    }

    #[test]
    fn a_net_whose_tables_do_not_go_together_is_refused_before_it_remembers() {
        let recalls = Recalls::read(&small(""), 2, 0).unwrap();
        let one = recalls.after(&recalls.nothing(), 1);
        assert_eq!(one.out.len(), 2);
        for other in [
            "decoder.lstm.weight_ih_l0",
            "decoder.lstm.weight_hh_l0",
            "decoder.lstm_proj.weight",
            "decoder.conv2_in.weight",
            "decoder.conv2_out.weight",
        ] {
            assert!(Recalls::read(&small(other), 2, 0).is_err(), "{other}");
        }
    }
}
