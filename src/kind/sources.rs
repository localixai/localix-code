//! What a session's companion (the chat) attaches of its session besides files, as sources:
//! the project's uncommitted changes, the session's terminal, and a commit. A source is named
//! as the person attaches it and gathered as the message goes, so what the agent reads is what
//! is there then; the tab asks the desk for it ([`super::Tab::gather`]), and to bring the source
//! in front where the person can see it ([`super::Tab::show`]).

/// A source the chat attaches.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Source {
    /// The project's uncommitted changes, as a diff and the untracked files' names.
    Changes,
    /// What the session's terminal shows and holds above it.
    Terminal,
    /// One commit of the project, by its name (hex digits).
    Commit(String),
}

impl Source {
    /// The source a page names (`changes`, `terminal`, `commit` with its name in `reference`);
    /// none for one the window does not know or a commit with no name.
    pub fn named(name: &str, reference: Option<&str>) -> Option<Self> {
        match (name, reference) {
            ("changes", _) => Some(Self::Changes),
            ("terminal", _) => Some(Self::Terminal),
            ("commit", Some(sha)) if !sha.is_empty() => Some(Self::Commit(sha.to_string())),
            _ => None,
        }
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
}

impl Shown {
    /// What a page names (`git`, `terminal`); none for anything else.
    pub fn named(name: &str) -> Option<Self> {
        match name {
            "git" => Some(Self::Git),
            "terminal" => Some(Self::Terminal),
            _ => None,
        }
    }
}
