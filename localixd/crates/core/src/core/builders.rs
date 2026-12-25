//! What a core is given beyond its [`Boot`](crate::Boot), each by a builder on the core the shell
//! has made: what it read of the machine or of the store, or decided, once at start.

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::ext::models::ModelValue;
use localixd_contracts::ext::prefs::Prefs as Kept;
use localixd_contracts::store::{ProjectRecord, QueueKept};

use super::Core;
use crate::daemon::Restart;
use crate::models::Models;
use crate::prefs::Prefs;
use crate::projects::Projects;
use crate::queue::Queues;
use crate::terminals::TerminalLimits;

impl Core {
    /// The same, running `shell` for a terminal of the shell source (`terminals.shell`), with
    /// the locale it names for every terminal; none (the default), such a terminal is refused.
    #[must_use]
    pub fn with_shell(mut self, shell: Option<crate::terminals::Shell>) -> Self {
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

    /// The same, on the machine of device id `machine` (`ai.localix/daemon.machine`); none while
    /// it has no device key.
    #[must_use]
    pub fn on_machine(
        mut self,
        machine: Option<localixd_contracts::ext::machines::MachineId>,
    ) -> Self {
        self.protocol.machine = machine;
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

    /// The same, with the settings the person's clients keep as the store kept them: the map
    /// the daemon starts from.
    #[must_use]
    pub fn with_prefs(mut self, prefs: Kept) -> Self {
        self.prefs = Prefs::new(prefs);
        self
    }

    /// The same, using the computer for `user`, the OS user the daemon runs as: only a component
    /// of that user's session is let in (LXD-043). Without it, none is.
    #[must_use]
    pub fn with_computer_user(mut self, user: String) -> Self {
        self.computer = Box::new(crate::computer::Computer::for_user(user));
        self
    }

    /// The same, with the person's work as the store kept it: project identities, tasks and the
    /// receipts still kept.
    #[must_use]
    pub fn with_work(mut self, kept: localixd_contracts::store::WorkKept) -> Self {
        self.work = crate::work::Work::new(kept);
        self
    }

    /// The same, with the projects the person opened as the store kept them: the list the
    /// daemon starts from, none held or warm.
    #[must_use]
    pub fn with_projects(mut self, projects: Vec<ProjectRecord>) -> Self {
        self.projects = Projects::new(projects);
        self
    }

    /// The same, with the prompts that waited in their sessions' queues as the store kept them,
    /// each decided on its device's grant among `grants` when it goes: every queue stands until a
    /// person says it goes on.
    #[must_use]
    pub fn with_queues(mut self, kept: QueueKept, grants: &[DeviceGrant]) -> Self {
        self.queues = Queues::new(kept, grants, self.world.wall_millis());
        self
    }

    /// The same, restarting itself as `restart` says (`_ai.localix/daemon/restart`): the shell
    /// that runs `serve` on a system that can replace its process says it can; without, a
    /// restart is refused.
    #[must_use]
    pub fn with_restart(mut self, restart: Restart) -> Self {
        self.daemon.can_restart(restart);
        self
    }

    /// The same, with the shell's MCP bridge at `base` (`http://127.0.0.1:<port>/mcp/<secret>`):
    /// `initialize` offers `session.mcp.acp`, and each `acp` server a client names reaches its
    /// harness as an `http` one under it (`bridge.rs`). None (the default), no bridge.
    #[must_use]
    pub fn with_mcp_bridge(mut self, base: Option<String>) -> Self {
        self.world.mcp_bridge = base;
        self
    }
}
