//! The applications' own sessions beside the person's chats, against a list that never heard of them
//! (V1): whatever becomes of a question (`system`) or a dialog that stays (`aside`), made now or
//! before this daemon, moved, turned, titled or deleted, it is not listed, nobody is told, and the
//! chats' list goes on as if there were none.

use std::collections::BTreeSet;

use localixd_contracts::ids::SessionId;
use proptest::prelude::*;
use proptest::test_runner::RngSeed;

use super::super::Index;
use super::first_turn::{Step, apply, event, step, world};
use crate::sessions::{Event, Making};
use crate::{ConnId, World};

/// What the sessions by number are: chats, a question, a dialog, and a dialog from before.
const MAKINGS: [Making; 5] = [
    Making::New,
    Making::New,
    Making::System(ConnId::new(1)),
    Making::Aside,
    Making::Aside,
];
const BEFORE: usize = 4;

fn id_of(number: usize) -> SessionId {
    SessionId::new(format!("s-{number}"))
}

proptest! {
    #![proptest_config(ProptestConfig {
        rng_seed: RngSeed::Fixed(20_261_226),
        failure_persistence: None,
        ..ProptestConfig::default()
    })]

    #[test]
    fn the_list_is_as_if_there_were_none_of_an_applications_own(
        steps in proptest::collection::vec((0..MAKINGS.len(), step()), 1..60)
    ) {
        let (mut index, mut world) = (Index::default(), world());
        let (mut plain, mut other): (Index, World) = (Index::default(), super::first_turn::world());
        world.asides.insert(id_of(BEFORE));
        let mut live = BTreeSet::from([BEFORE]);
        for (number, step) in steps {
            let id = id_of(number);
            let mut raised = event(&step, &id, &world, "alpha");
            // The sessions raise a turn, a title or a deletion only of a session they hold, and
            // keep a dialog among the applications' own as they make it.
            let held = live.contains(&number);
            if let Event::Created { making, .. } = &mut raised {
                *making = if held { Making::Again } else { MAKINGS[number] };
                if *making == Making::Aside {
                    world.asides.insert(id.clone());
                }
                live.insert(number);
            } else if !held {
                continue;
            }
            if matches!(step, Step::Deleted) {
                live.remove(&number);
            }
            let told = apply(&mut index, &mut world, &raised);
            if MAKINGS[number] == Making::New {
                prop_assert_eq!(told, apply(&mut plain, &mut other, &raised));
            } else {
                prop_assert_eq!(told, vec![], "{:?} of {:?}", step, id);
                prop_assert!(index.rows.get(&id).is_none());
            }
            prop_assert_eq!(index.len(), plain.len());
            let kept: Vec<usize> = [3, BEFORE].into_iter().filter(|own| live.contains(own)).collect();
            let kept: BTreeSet<SessionId> = kept.into_iter().map(id_of).collect();
            prop_assert_eq!(&world.asides, &kept, "each until it is deleted");
        }
        let numbered = index.changes(&mut world).cursor().seq();
        prop_assert_eq!(numbered, plain.changes(&mut other).cursor().seq());
    }
}
