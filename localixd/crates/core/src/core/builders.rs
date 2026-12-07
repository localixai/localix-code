//! What a core is given beyond its [`Boot`](crate::Boot), each by a builder on the core the shell
//! has made: what it read of the machine or of the store, or decided, once at start.

use localixd_contracts::ext::models::ModelValue;

use super::Core;
use crate::harnesses;
use crate::models::Models;
use crate::terminals::TerminalLimits;

impl Core {
    /// The same, running `shell` for a terminal of the shell source (`terminals.shell`); none
    /// (the default), such a terminal is refused.
    #[must_use]
    pub fn with_shell(mut self, shell: Option<harnesses::Launch>) -> Self {
        self.terminals.run_shell(shell);
        self
    }

    /// The same, a terminal opened with no folder starting in the person's `home`, as the
    /// composition root read it; none (the default), such an open is refused.
    #[must_use]
    pub fn with_home(mut self, home: Option<String>) -> Self {
        self.terminals.start_in(home);
        self
    }

    /// The same, with how many terminals may be open at once and the history each keeps, as
    /// `daemon.toml` says; without, the daemon's own.
    #[must_use]
    pub fn with_terminal_limits(mut self, limits: TerminalLimits) -> Self {
        self.terminals.limit(limits);
        self
    }

    /// The same, with the models the person starred as the store kept them: the list the
    /// daemon starts from, the first starred first.
    #[must_use]
    pub fn with_favorites(mut self, favorites: Vec<ModelValue>) -> Self {
        self.models = Models::new(favorites);
        self
    }
}
