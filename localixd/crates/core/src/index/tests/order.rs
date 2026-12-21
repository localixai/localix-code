//! The list's order (LXD-051): a session moves only when the person writes in it, never on an
//! answer, a turn's end or a title.

use localixd_contracts::ids::SessionId;
use localixd_contracts::meta::TurnState;

use super::super::Index;
use super::first_turn::{Step, apply, event, world};
use crate::World;

/// The list's order moves only when the person writes (LXD-051): a turn that begins (a prompt)
/// moves a session to the top; its end, when the answer came, changes only the time shown; a
/// title moves nothing.
#[test]
fn a_row_moves_only_when_the_person_writes() {
    let mut world = world();
    let mut index = Index::default();
    let (one, two) = (
        SessionId::new("s-1".to_owned()),
        SessionId::new("s-2".to_owned()),
    );
    let step = |index: &mut Index, world: &mut World, id: &SessionId, step: Step| {
        let raised = event(&step, id, world, "alpha");
        apply(index, world, &raised);
    };
    step(&mut index, &mut world, &one, Step::Made("alpha"));
    step(&mut index, &mut world, &two, Step::Made("alpha"));
    // The person writes in `s-1`, then in `s-2`, while `s-1`'s answer still comes.
    step(
        &mut index,
        &mut world,
        &one,
        Step::Turned(TurnState::Running),
    );
    step(
        &mut index,
        &mut world,
        &two,
        Step::Turned(TurnState::Running),
    );
    let first = |index: &Index| index.rows.after(None).next().map(|(_, row)| row.id.clone());
    assert_eq!(
        first(&index),
        Some(two.clone()),
        "the last written in is first"
    );
    let shown = |index: &Index| index.rows.get(&one).map(|row| row.updated_at.clone());
    let before = shown(&index);
    // `s-1`'s answer ends: the time it shows moves, its place does not.
    step(&mut index, &mut world, &one, Step::Turned(TurnState::Idle));
    assert_ne!(
        shown(&index),
        before,
        "the time shown is the last message's"
    );
    assert_eq!(
        first(&index),
        Some(two.clone()),
        "a turn's end moves nothing"
    );
    // A title moves nothing either.
    step(&mut index, &mut world, &one, Step::Titled);
    assert_eq!(first(&index), Some(two));
    // The person writes in `s-1` again: it moves to the top.
    step(
        &mut index,
        &mut world,
        &one,
        Step::Turned(TurnState::Running),
    );
    assert_eq!(first(&index), Some(one));
}
