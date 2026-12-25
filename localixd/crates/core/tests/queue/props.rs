//! The queue against what a person must be able to count on, over random runs of everything that
//! can come at once: puts and puts again, edits, removes, `now`, resumes, the same word said twice, and
//! stops, a client that
//! speaks ACP alone, an agent that takes, refuses, ends its turn or ends itself, a store that
//! answers one write at a time and late, and a daemon stopped between any two of its writes (V1).
//!
//! - A prompt the daemon said it has is sent or still waits: it is never lost, a restart included.
//! - It is given to the agent once: again only when the agent refused it, or a person said so of
//!   one that may have gone.
//! - One taken out, or whose place another took, is never sent.
//! - A prompt goes only when nothing else runs, and none goes after a stop until a person says so.
//! - At rest every client was told the queue as it is, and one that does not stand is empty.
//!
//! Seeded, so a failure repeats.

use proptest::prelude::*;
use proptest::test_runner::{Config, RngSeed};

use crate::model::Run;

#[derive(Debug, Clone, Copy)]
pub(crate) enum Op {
    /// A new prompt.
    Put,
    /// The prompt at this index put again, as a client does whose answer was lost.
    Again(usize),
    /// A new prompt written while the queue stands, as far as its client knows.
    Write,
    /// The last word to go on said again, as a client does whose answer was lost.
    Late,
    /// A new prompt in the place of this one.
    Edit(usize),
    Remove(usize),
    Now(usize),
    Resume,
    Stop,
    /// A client that speaks ACP alone sends a prompt.
    Plain,
    /// The store answers its oldest call.
    Store,
    /// The agent takes the oldest prompt it was given.
    Take,
    Refuse,
    /// Its turn ends so.
    End(&'static str),
    /// Its process ends.
    Die,
    /// The daemon stops once this many of the store's calls were kept, and starts again.
    Restart(usize),
}

fn op() -> impl Strategy<Value = Op> {
    prop_oneof![
        6 => Just(Op::Put),
        2 => any::<usize>().prop_map(Op::Again),
        2 => Just(Op::Write),
        2 => Just(Op::Late),
        2 => any::<usize>().prop_map(Op::Edit),
        3 => any::<usize>().prop_map(Op::Remove),
        3 => any::<usize>().prop_map(Op::Now),
        3 => Just(Op::Resume),
        3 => Just(Op::Stop),
        1 => Just(Op::Plain),
        14 => Just(Op::Store),
        6 => Just(Op::Take),
        1 => Just(Op::Refuse),
        6 => prop_oneof![4 => Just("end_turn"), 1 => Just("cancelled"), 1 => Just("error")]
            .prop_map(Op::End),
        1 => Just(Op::Die),
        1 => (0..4_usize).prop_map(Op::Restart),
    ]
}

proptest! {
    #![proptest_config(Config {
        cases: 1_500,
        rng_seed: RngSeed::Fixed(60),
        failure_persistence: None,
        ..Config::default()
    })]

    #[test]
    fn no_prompt_is_lost_or_sent_twice_whatever_comes_at_once(
        ops in proptest::collection::vec((op(), prop::bool::weighted(0.15)), 1..60),
    ) {
        let mut run = Run::new();
        for (op, rest) in ops {
            run.step(op)?;
            // Now and then everything comes to rest between two steps.
            if rest {
                run.rest()?;
            }
        }
        run.see_through()?;
    }
}
