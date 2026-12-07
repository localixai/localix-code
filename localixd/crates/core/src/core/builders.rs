//! What a core is given beyond its [`Boot`](crate::Boot), each by a builder on the core the shell
//! has made: what it read of the machine or of the store, or decided, once at start.

use localixd_contracts::ext::models::ModelValue;

use super::Core;
use crate::harnesses;
use crate::models::Models;
use crate::terminals::Terminals;

impl Core {
    /// The same, running `shell` for a terminal of the shell source (`terminals.shell`); none
    /// (the default), such a terminal is refused.
    #[must_use]
    pub fn with_shell(mut self, shell: Option<harnesses::Launch>) -> Self {
        self.terminals = Terminals::new(shell);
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
