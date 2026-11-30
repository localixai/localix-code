//! Shapes old session layouts once without changing the new work tabs.

use std::sync::Arc;

use crate::desk::beside::{document, is};
use crate::feed::Write;
use crate::layout::{self, Share, Tree, WorkspaceId};
use crate::ledger::{Kind, Row};

/// Workspace `workspace`'s tabs shaped as sessions keep them (`Desk::sessions_shaped`), `shown`
/// being the tab it shows, documents told by the desk's `kinds`. Whether anything changed.
pub(super) fn shape(
    write: &Write<'_, '_>,
    (workspace, shown): (WorkspaceId, Option<layout::TabId>),
    kinds: &[Arc<dyn crate::kind::Kind>],
) -> Result<bool, String> {
    let tx = write.tx();
    let a_document = |kind: Kind| document(kinds, kind);
    let now = crate::board::now();
    let mut changed = false;
    let mut alone: Vec<(layout::TabId, Row)> = vec![];
    for tab in layout::tabs(tx, workspace)? {
        // A work session's tab, marked or known by what it holds (a chat, a stack of
        // terminals), keeps the shape its roles give it.
        if tab.work || super::work_surface::work(tx, &tab.tree)? {
            continue;
        }
        match &tab.tree {
            Tree::Leaf { pane } if is(tx, *pane, a_document)? => alone.push((tab.id, *pane)),
            Tree::Branch {
                across: true,
                children,
            } => {
                let [one, other] = children.as_slice() else {
                    continue;
                };
                let (Tree::Leaf { pane: first }, Tree::Leaf { pane: second }) =
                    (&one.tree, &other.tree)
                else {
                    continue;
                };
                let terminal = |pane: Row| is(tx, pane, |kind| kind == Kind::Terminal);
                let (doc, session) =
                    match (is(tx, *first, a_document)?, is(tx, *second, a_document)?) {
                        (true, false) if terminal(*second)? => (one, other),
                        (false, true) if terminal(*first)? => (other, one),
                        _ => continue,
                    };
                let Some(pane) = doc.tree.panes().first().copied() else {
                    continue;
                };
                let stack = Share {
                    share: doc.share,
                    tree: Tree::stack_of(pane),
                };
                let children = match std::ptr::eq(doc, one) {
                    true => vec![stack, session.clone()],
                    false => vec![session.clone(), stack],
                };
                let tree = Tree::Branch {
                    across: true,
                    children,
                };
                layout::set_tree(tx, tab.id, &tree, tab.focused)?;
                changed = true;
            }
            Tree::Leaf { .. } | Tree::Stack { .. } | Tree::Branch { .. } => {}
        }
    }
    let Some((first, _)) = alone.first() else {
        return Ok(changed);
    };
    // One tab for them all: the one shown among them stays the one in sight.
    let kept = (alone.iter().find(|(id, _)| Some(*id) == shown)).map_or(*first, |(id, _)| *id);
    let in_sight = alone
        .iter()
        .find(|(id, _)| *id == kept)
        .map(|(_, pane)| *pane);
    for (id, _) in &alone {
        if *id != kept {
            layout::close_tab(tx, *id, now)?;
        }
    }
    let panes: Vec<Row> = alone.iter().map(|(_, pane)| *pane).collect();
    let Some(in_sight) = in_sight else {
        return Ok(changed);
    };
    let tree = Tree::Stack {
        panes,
        shown: in_sight,
    };
    layout::set_tree(tx, kept, &tree, Some(in_sight))?;
    if shown.is_some_and(|shown| alone.iter().any(|(id, _)| *id == shown)) {
        layout::show_tab(tx, workspace, Some(kept))?;
    }
    Ok(true)
}

/// Every tab of workspace `workspace` still not a work session made one, as each new pane is
/// now, its panes where they were: a terminal with its documents beside it, the person's splits.
/// So the side lists sessions alone, and no tab a run before kept is out of reach. Whether any
/// was.
pub(super) fn into_work(write: &Write<'_, '_>, workspace: WorkspaceId) -> Result<bool, String> {
    let tx = write.tx();
    let mut changed = false;
    for tab in layout::tabs(tx, workspace)?
        .into_iter()
        .filter(|tab| !tab.work)
    {
        layout::mark_work(tx, tab.id)?;
        changed = true;
    }
    Ok(changed)
}
