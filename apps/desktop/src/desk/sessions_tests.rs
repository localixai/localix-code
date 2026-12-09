//! Tests of a work session's placement: its documents in the centre's stack, its chat on the
//! right, and what is in sight there kept as its terminals close.

use std::sync::Arc;

use super::super::Desk;
use super::super::tests::desk_on;
use crate::layout;
use crate::ledger::{self, Kind, Opened};
use crate::testing::Scratch;

/// A pane of `kind` in project `project`, open in the ledger.
fn pane(desk: &Desk, project: crate::projects::ProjectId, kind: Kind) -> i64 {
    let opened = Opened {
        project,
        kind,
        agent: None,
        title: "",
        url: None,
        cwd: None,
        command: None,
    };
    (desk.feed.store())
        .write(|tx| ledger::open(tx, &opened, 1))
        .unwrap()
}

/// The kind of the chat beside a session: a document kind whose tab is the session's companion.
static CHAT: crate::kind::About = crate::kind::About {
    id: "chat",
    letter: 'c',
    document: true,
    ..crate::kind::testing::ECHO
};

/// The chat's kind listed as this thread's.
fn chat_listed() {
    crate::kind::install(vec![crate::kind::testing::Echo::companion(&CHAT)]);
}

#[test]
fn work_tabs_keep_centre_selection_and_the_agent_on_the_right_after_a_terminal_closes() {
    use super::super::beside::Beside;
    chat_listed();
    let store = Arc::new(crate::store::Store::memory().unwrap());
    let (desk, scratch) = (desk_on(Arc::clone(&store)), Scratch::new());
    let project = desk.project(scratch.path()).unwrap().id;
    let [first, second, file, chat, another_chat, independent] = [
        Kind::Terminal,
        Kind::Terminal,
        Kind::File,
        Kind::Made("chat"),
        Kind::Made("chat"),
        Kind::Terminal,
    ]
    .map(|kind| pane(&desk, project, kind));
    let (work, other) = desk
        .feed
        .write(|write| {
            let place = (project, None);
            Desk::place_work(write, first, place, (true, true), 1)?;
            Desk::place_work(write, independent, place, (true, true), 1)?;
            for row in [second, file, chat, another_chat] {
                assert!(
                    Desk::place_beside(
                        write,
                        row,
                        Beside {
                            anchor: first,
                            person: true
                        },
                        2
                    )?
                    .is_some()
                );
            }
            Ok((
                layout::tab_of(write.tx(), first)?.unwrap(),
                layout::tab_of(write.tx(), independent)?.unwrap(),
            ))
        })
        .unwrap();
    let read = |id| store.read(|db| Ok(layout::tab(db, id)?.unwrap())).unwrap();
    assert_ne!(work, other);
    assert_eq!(read(work).tree.stacked(), [first, second, file]);
    assert_eq!(read(work).tree.visible(), [file, another_chat]);
    assert!(read(work).tree.holds(&chat));
    assert_eq!(read(other).tree.visible(), [independent]);
    desk.show_pane(second).unwrap();
    desk.show_pane(chat).unwrap();
    assert_eq!(read(work).tree.visible(), [second, chat]);
    desk.show_pane(file).unwrap();
    desk.show_pane(another_chat).unwrap();
    assert_eq!(read(work).tree.visible(), [file, another_chat]);
    assert!(desk.documents_of("t1", first).is_empty());
    desk.feed
        .write(|write| {
            Desk::unplace_pane(write, first, 3)?;
            Desk::unplace_pane(write, second, 3)
        })
        .unwrap();
    assert_eq!(read(work).tree.visible(), [file, another_chat]);
    desk.feed
        .write(|write| Desk::unplace_pane(write, another_chat, 4))
        .unwrap();
    assert_eq!(read(work).tree.visible(), [file, chat]);
    assert_eq!(read(other).tree.visible(), [independent]);
    desk.shutdown();
}
