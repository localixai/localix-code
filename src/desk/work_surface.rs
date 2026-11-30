//! Placement of the centre tabs and right-hand agent within a saved work tab.

use super::super::{Call, Desk};
use crate::desk::beside::is;
use crate::layout::{Share, Tree};
use crate::ledger::{self, Kind, Row};
use crate::store::Connection;

/// Whether a pane of `kind` is a session's companion, the agent on the right: a tab of the kind
/// that says it is one (`crate::kind::Kind::companion`).
pub(in crate::desk) fn agent(kind: Kind) -> bool {
    match kind {
        Kind::Made(name) => crate::kind::companion().is_some_and(|about| about.id == name),
        Kind::Page | Kind::File | Kind::Terminal | Kind::Board => false,
    }
}

/// A centre stack belongs to a work tab when it holds a terminal or has a companion.
pub(in crate::desk) fn work(db: &Connection, tree: &Tree) -> Result<bool, String> {
    for row in tree.panes() {
        if let Some(pane) = ledger::get(db, row)?
            && (agent(pane.kind) || (pane.kind == Kind::Terminal && tree.stacked().contains(&row)))
        {
            return Ok(true);
        }
    }
    Ok(false)
}

/// The tree of a work session holding pane `pane` alone, in its role: the companion on the
/// right; a document in the centre's stack; a terminal too where `stacked` (a session started
/// as one, which its documents share the centre with), else in sight on its own, its documents
/// to come in a stack beside it.
pub(in crate::desk) fn lone(db: &Connection, pane: Row, stacked: bool) -> Result<Tree, String> {
    let terminal = is(db, pane, |kind| kind == Kind::Terminal)?;
    Ok(match is(db, pane, agent)? || (terminal && !stacked) {
        true => Tree::leaf(pane),
        false => Tree::stack_of(pane),
    })
}

/// Put a pane into its role, the rest of the tree as it was: a pane of the centre joins its
/// stack (one made on the right of the centre's panes when it has none) and is the one in
/// sight; the companion joins the right, made at its share beside the centre when there is
/// none, and the centre keeps the pane it had in sight. The person's splits stay.
pub(in crate::desk) fn insert(
    db: &Connection,
    tree: &Tree,
    pane: Row,
    as_agent: bool,
    focus: Option<Row>,
) -> Result<Tree, String> {
    let Some(tree) = tree.clone().without(&pane) else {
        return Ok(alone(pane, as_agent));
    };
    let (centre, right, share) = sides(db, tree)?;
    let (centre, right) = match (as_agent, centre, right) {
        (true, centre, Some(mut right)) => {
            right.stack(pane);
            (centre, Some(as_right(right)))
        }
        (true, centre, None) => (centre, Some(Tree::leaf(pane))),
        (false, Some(mut centre), right) => {
            centre.stack(pane);
            (Some(centre), right)
        }
        (false, None, right) => (Some(Tree::stack_of(pane)), right),
    };
    let centre = centre.map(|mut centre| {
        if as_agent && let Some(focus) = focus.filter(|focus| centre.stacked().contains(focus)) {
            centre.show(&focus);
        }
        centre
    });
    Ok(match (centre, right) {
        (Some(centre), Some(right)) => Tree::Branch {
            across: true,
            children: vec![
                Share {
                    share,
                    tree: centre,
                },
                Share {
                    share: 1.0 - share,
                    tree: right,
                },
            ],
        },
        (Some(one), None) | (None, Some(one)) => one,
        (None, None) => alone(pane, as_agent),
    })
}

/// A tree of `pane` alone in its role.
fn alone(pane: Row, as_agent: bool) -> Tree {
    match as_agent {
        true => Tree::leaf(pane),
        false => Tree::stack_of(pane),
    }
}

/// The right's panes one over the other, the last put there in sight: a stack, not the side
/// by side `Tree::stack` makes of a pane alone.
fn as_right(right: Tree) -> Tree {
    let panes = right.panes();
    match panes.last().copied() {
        Some(shown) if panes.len() > 1 => Tree::Stack { panes, shown },
        _ => right,
    }
}

/// `tree` as its centre and its right (the companions, the last child of a tab side by side
/// that holds them alone), and the centre's share of the width.
fn sides(db: &Connection, tree: Tree) -> Result<(Option<Tree>, Option<Tree>, f64), String> {
    let agents = |tree: &Tree| -> Result<bool, String> {
        for row in tree.panes() {
            if !is(db, row, agent)? {
                return Ok(false);
            }
        }
        Ok(true)
    };
    if agents(&tree)? {
        return Ok((None, Some(tree), CENTRE));
    }
    if let Tree::Branch {
        across: true,
        mut children,
    } = tree.clone()
        && children.len() >= 2
        && let Some(last) = children.last()
        && agents(&last.tree)?
    {
        let right = children.pop().map(|last| last.tree);
        let share: f64 = children.iter().map(|child| child.share).sum();
        let centre = match children.len() {
            1 => children.pop().map(|child| child.tree),
            _ => {
                let whole: f64 = children.iter().map(|child| child.share).sum();
                for child in &mut children {
                    child.share /= whole;
                }
                Some(Tree::Branch {
                    across: true,
                    children,
                })
            }
        };
        return Ok((centre, right, share.clamp(0.1, 0.9)));
    }
    Ok((Some(tree), None, CENTRE))
}

/// The centre's share of a work session's width beside its companion.
const CENTRE: f64 = 0.62;

impl Desk {
    /// A new work session starts with its own shell and its companion beside it (the chat),
    /// when a kind is one.
    pub(in crate::desk) fn work_session(&self, call: &Call, group: &str) -> Result<(), String> {
        let call = Call {
            from: None,
            ..*call
        };
        let shell = self.terminal_in(&call, group, ("", "", ""), (None, true))?;
        let companion = (self.made.kinds.iter()).find(|kind| kind.companion());
        if let Some(chat) = companion.map(|kind| kind.about()) {
            self.made(
                &Call {
                    from: Some(&shell),
                    ..call
                },
                chat,
                &serde_json::json!({}),
            )
            .map_err(|failure| failure.message().to_string())?;
        }
        Ok(())
    }

    /// The person named the work session pane `key` is in (empty: by its number again), kept
    /// on the writer thread after what the window told before.
    pub(in crate::desk) fn named_later(self: &std::sync::Arc<Self>, key: &str, words: &str) {
        let (desk, key, words) = (
            std::sync::Arc::clone(self),
            key.to_string(),
            words.to_string(),
        );
        self.write_later(move || {
            if let Err(why) = desk.name_session(&key, &words) {
                log::warn!("the session's name is not kept: {why}");
            }
        });
    }

    /// Work session of pane `key` called `words` (none: by its number); whether it is one.
    pub(in crate::desk) fn name_session(&self, key: &str, words: &str) -> Result<bool, String> {
        let Some((pane, _)) = crate::lock(&self.ledger).get(key).copied() else {
            return Ok(false);
        };
        let words = words.trim();
        self.feed.write(|write| {
            let Some(id) = crate::layout::tab_of(write.tx(), pane)? else {
                return Ok(false);
            };
            let Some(tab) = crate::layout::tab(write.tx(), id)? else {
                return Ok(false);
            };
            if !(tab.work || work(write.tx(), &tab.tree)?) {
                return Ok(false);
            }
            let named = (!words.is_empty()).then_some(words);
            crate::layout::name_work(write.tx(), id, named)?;
            crate::desk::layout::told(write, &[crate::feed::Entity::Tab { id }])?;
            Ok(true)
        })
    }

    /// Whether pane `key` is in a work session's tab.
    pub(in crate::desk) fn in_work_session(&self, key: &str) -> bool {
        self.work_tab_of(key).is_some()
    }

    /// The work session pane `key` is in: its tab, whose id is the session's number.
    pub(in crate::desk) fn work_tab_of(&self, key: &str) -> Option<crate::layout::Tab> {
        let (row, _) = crate::lock(&self.ledger).get(key).copied()?;
        (self.feed.store())
            .read(|db| {
                let Some(id) = crate::layout::tab_of(db, row)? else {
                    return Ok(None);
                };
                let Some(tab) = crate::layout::tab(db, id)? else {
                    return Ok(None);
                };
                Ok((tab.work || work(db, &tab.tree)?).then_some(tab))
            })
            .ok()
            .flatten()
    }

    /// Open a shell or an agent in the active work tab, or start a separate session.
    pub(in crate::desk) fn work_terminal(
        &self,
        call: &Call,
        group: &str,
        command: &str,
        separate: bool,
    ) -> Result<(), String> {
        let source = if separate {
            None
        } else {
            self.opens_in(call).and_then(|beside| {
                crate::lock(&self.ledger)
                    .iter()
                    .find(|(_, (row, _))| *row == beside.anchor)
                    .map(|(key, _)| key.clone())
            })
        };
        let call = Call {
            from: source.as_deref(),
            ..*call
        };
        self.terminal_in(&call, group, (command, command, ""), (None, true))
            .map(drop)
    }
}

#[cfg(test)]
#[path = "work_surface_tests.rs"]
mod tests;
