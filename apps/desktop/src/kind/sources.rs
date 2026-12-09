//! What a session's companion (the chat) attaches of its session besides files, as sources:
//! the project's changes, the session's terminal, a commit, and a card of the project's board. A source is the chip's own
//! reference, as every host reads it (`ContextRef` in `packages/contracts/src/context.ts`), of
//! the kinds the window reads; it is gathered as the message goes, so what the agent reads is
//! what is there then; the tab asks the desk for it ([`super::Tab::gather`]), and to bring the
//! source in front where the person can see it ([`super::Tab::show`]).

use serde::Deserialize;

/// A source the chat attaches: a `ContextRef` of a kind the window reads, by its own fields
/// (what the window does not read of it, its folder and its label, is left).
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Source {
    /// The project's changes: the work tree's against HEAD with the untracked files' names, or
    /// the index's.
    Changes { scope: ChangeScope },
    /// What the session's terminal shows and holds above it (`terminal`: its name on the chip).
    Terminal { terminal: String },
    /// One commit of the project, by its name (hex digits).
    Commit { hash: String },
    /// One card of the project's board, by its id: its column, note and what happened to it.
    Card { card: String },
}

/// Which changes a `changes` source holds, as `ContextRef`'s `ChangeScope` names them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ChangeScope {
    Working,
    Staged,
}

impl Source {
    /// The source a chip's reference is; why not, for a kind the window reads no text of or a
    /// reference without what its kind needs.
    pub fn of(reference: Option<&serde_json::Value>) -> Result<Self, String> {
        let reference = reference.ok_or("the window reads no source without its reference")?;
        Self::deserialize(reference).map_err(|why| {
            let kind = reference["kind"].as_str().unwrap_or("?");
            format!("the window reads no `{kind}` source so: {why}")
        })
    }
}

/// A source's text as it was gathered, and whether it was cut to the most a message takes.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Gathered {
    pub text: String,
    pub truncated: bool,
}

/// What a source's chip brings in front.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Shown {
    /// The side's Git view of the project.
    Git,
    /// The session's terminal, which takes the keys.
    Terminal,
    /// The project's board, opened where it is not.
    Board,
}

impl Shown {
    /// What a page names (`git`, `terminal`, `board`); none for anything else.
    pub fn named(name: &str) -> Option<Self> {
        match name {
            "git" => Some(Self::Git),
            "terminal" => Some(Self::Terminal),
            "board" => Some(Self::Board),
            _ => None,
        }
    }
}
