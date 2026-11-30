//! Tests of the tabs a run before left, brought to the shape sessions keep: a document beside
//! a terminal is that terminal's, documents alone join a session of their project, and where it
//! has none they are one tab.

use std::sync::Arc;

use super::super::Desk;
use super::super::tests::desk_on;
use crate::layout::{self, Share, Tree};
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
fn the_tabs_of_a_run_before_are_shaped_as_sessions_keep_them() {
    let store = Arc::new(crate::store::Store::memory().unwrap());
    let (desk, scratch) = (desk_on(Arc::clone(&store)), Scratch::new());
    let project = desk.project(scratch.path()).unwrap().id;
    let [term, page, file, other, board] = [
        Kind::Terminal,
        Kind::Page,
        Kind::File,
        Kind::Page,
        Kind::Board,
    ]
    .map(|kind| pane(&desk, project, kind));
    let half = |pane: i64| Share {
        share: 0.5,
        tree: Tree::leaf(pane),
    };
    let space = store
        .write(|tx| {
            let window = layout::open_window(tx, 1)?;
            let space = layout::workspace_of(tx, window, project, 1)?;
            // A terminal with a page on its right, as the run before kept what an agent opened.
            let split = Tree::Branch {
                across: true,
                children: vec![half(term), half(page)],
            };
            layout::open_tab(tx, space, &split, Some(term), None, 1)?;
            layout::open_tab(tx, space, &Tree::leaf(file), None, None, 1)?;
            layout::open_tab(tx, space, &Tree::leaf(board), None, None, 1)?;
            let shown = layout::open_tab(tx, space, &Tree::leaf(other), None, None, 1)?;
            layout::show_tab(tx, space, Some(shown))?;
            Ok(space)
        })
        .unwrap();

    desk.sessions_shaped();
    let read = || store.read(|db| layout::tabs(db, space)).unwrap();
    let tabs = read();
    let seen: Vec<Vec<i64>> = tabs.iter().map(|tab| tab.tree.visible()).collect();
    // The page is the terminal's document, where it was, and the ones that stood alone join
    // it: the one that was shown is the one in sight, in the session the project shows now.
    // The board stood alone too: it is a document of the session now, never a tab of its own.
    assert_eq!(seen, [vec![term, other]]);
    assert_eq!(tabs[0].tree.stacked(), [page, file, board, other]);
    assert_eq!(tabs[0].focused, Some(term));
    assert!(tabs[0].work, "a work session, as every tab is");
    let shown = store
        .read(|db| Ok(layout::workspace(db, space)?.and_then(|space| space.shown)))
        .unwrap();
    assert_eq!(shown, Some(tabs[0].id));

    // Shaped once: a second pass changes nothing.
    desk.sessions_shaped();
    assert_eq!(read(), tabs);
    desk.shutdown();
}

#[test]
fn documents_alone_are_one_tab_while_their_project_has_no_session() {
    let store = Arc::new(crate::store::Store::memory().unwrap());
    let (desk, scratch) = (desk_on(Arc::clone(&store)), Scratch::new());
    let project = desk.project(scratch.path()).unwrap().id;
    let [page, file, board] =
        [Kind::Page, Kind::File, Kind::Board].map(|kind| pane(&desk, project, kind));
    let space = store
        .write(|tx| {
            let window = layout::open_window(tx, 1)?;
            let space = layout::workspace_of(tx, window, project, 1)?;
            for pane in [page, board, file] {
                layout::open_tab(tx, space, &Tree::leaf(pane), None, None, 1)?;
            }
            Ok(space)
        })
        .unwrap();

    desk.sessions_shaped();
    let tabs = store.read(|db| layout::tabs(db, space)).unwrap();
    let seen: Vec<Vec<i64>> = tabs.iter().map(|tab| tab.tree.visible()).collect();
    assert_eq!(seen, [vec![page]]);
    assert_eq!(tabs[0].tree.stacked(), [page, board, file]);
    assert!(tabs[0].work, "documents alone are a work session too");
    desk.shutdown();
}

#[test]
fn a_tab_with_a_chat_is_a_work_tab_even_where_it_was_never_marked_one() {
    chat_listed();
    let store = Arc::new(crate::store::Store::memory().unwrap());
    let (desk, scratch) = (desk_on(Arc::clone(&store)), Scratch::new());
    let project = desk.project(scratch.path()).unwrap().id;
    let [chat, page] = [Kind::Made("chat"), Kind::Page].map(|kind| pane(&desk, project, kind));
    let space = store
        .write(|tx| {
            let window = layout::open_window(tx, 1)?;
            let space = layout::workspace_of(tx, window, project, 1)?;
            layout::open_tab(tx, space, &Tree::leaf(chat), None, None, 1)?;
            layout::open_tab(tx, space, &Tree::leaf(page), None, None, 1)?;
            Ok(space)
        })
        .unwrap();

    desk.sessions_shaped();
    let tabs = store.read(|db| layout::tabs(db, space)).unwrap();
    // The chat is no loose document to gather with the page into a stack: it stays in sight,
    // a session the page joins.
    assert_eq!(tabs.len(), 1, "{tabs:?}");
    assert_eq!(tabs[0].tree.stacked(), [page]);
    assert_eq!(tabs[0].tree.visible(), [chat, page]);
    desk.shutdown();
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
    assert!(read(work).work);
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
    assert!(read(work).work);
    assert_eq!(read(work).tree.visible(), [file, another_chat]);
    desk.sessions_shaped();
    assert_eq!(read(work).tree.visible(), [file, another_chat]);
    desk.feed
        .write(|write| Desk::unplace_pane(write, another_chat, 4))
        .unwrap();
    assert_eq!(read(work).tree.visible(), [file, chat]);
    assert_eq!(read(other).tree.visible(), [independent]);
    desk.shutdown();
}
