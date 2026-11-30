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

/// Put a pane into its role, keeping the centre selection and an adjusted divider.
pub(in crate::desk) fn insert(
    db: &Connection,
    tree: &Tree,
    pane: Row,
    as_agent: bool,
    focus: Option<Row>,
) -> Result<Tree, String> {
    let mut centre = Vec::new();
    let mut agents = Vec::new();
    for row in tree.panes().into_iter().filter(|row| *row != pane) {
        if is(db, row, agent)? {
            agents.push(row);
        } else {
            centre.push(row);
        }
    }
    if as_agent {
        agents.push(pane);
    } else {
        centre.push(pane);
    }
    let selected = tree.doc().or(focus);
    let centre_seen = if as_agent {
        selected
            .filter(|row| centre.contains(row))
            .or_else(|| centre.first().copied())
    } else {
        Some(pane)
    };
    let shown_agent = if as_agent {
        Some(pane)
    } else {
        tree.visible().into_iter().find(|row| agents.contains(row))
    };
    let right = shown_agent
        .or_else(|| agents.first().copied())
        .map(|shown| {
            if agents.len() == 1 {
                Tree::leaf(shown)
            } else {
                Tree::Stack {
                    panes: agents,
                    shown,
                }
            }
        });
    let Some(shown) = centre_seen else {
        return Ok(right.unwrap_or_else(|| Tree::leaf(pane)));
    };
    let centre = Tree::Stack {
        panes: centre,
        shown,
    };
    let Some(right) = right else {
        return Ok(centre);
    };
    let share = match tree {
        Tree::Branch {
            across: true,
            children,
        } if children.len() == 2
            && matches!(children[0].tree, Tree::Stack { .. })
            && children[1].tree.panes().iter().all(|row| right.holds(row)) =>
        {
            children[0].share
        }
        Tree::Leaf { .. } | Tree::Stack { .. } | Tree::Branch { .. } => 0.62,
    };
    Ok(Tree::Branch {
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
    })
}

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
