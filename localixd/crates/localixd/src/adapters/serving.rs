//! What `localixd serve` gives the adapters as it starts: the services behind the calls of the
//! core (git, the files, the harnesses' catalog, the devices, the account, the MCP bridge) and
//! what they follow. An adapter not given its service answers that the daemon has none
//! (`acp --embedded`).

use super::Adapters;
use crate::files::FilesLink;
use crate::git::GitShell;
use crate::watch::AccessFollow;

impl Adapters {
    /// Starts the MCP bridge (`crate::mcp`): the base of its addresses, for the core; none when
    /// it could not listen.
    pub async fn serve_mcp(&mut self) -> Option<String> {
        let (link, base) =
            crate::mcp::start(&mut self.tasks, self.mailbox.clone(), self.log).await?;
        self.mcp = Some(link);
        Some(base)
    }

    /// Follows `access.toml` from now on: each change reaches the core as each device's grant.
    pub async fn follow_access(&self, follow: AccessFollow) {
        self.watch.follow_access(follow).await;
    }

    /// Follows the daemon's program from now on: replaced, the core is told to retire.
    pub async fn follow_binary(&self, follow: crate::watch::BinaryFollow) {
        self.watch.follow_binary(follow).await;
    }

    /// Carries out the core's git calls from now on with `git` (built once at start), and the
    /// files calls, whose search runs git from the same environment and never walks below the
    /// person's `home` (`crate::boot::person_home`), and which reach no more of the daemon's own
    /// folder than git does (S2).
    pub fn serve_git(&mut self, mut git: GitShell, home: Option<std::sync::Arc<std::path::Path>>) {
        git.person.clone_from(&home);
        self.files = Some(FilesLink::start(
            git.base(),
            git.program(),
            home,
            Some(git.own()),
        ));
        self.git = Some(git);
    }

    /// What finds the files the link's devices read on the go (`crate::files::reading`), for the
    /// daemon whose own folder is `home`.
    #[must_use]
    pub fn finder(home: &std::path::Path) -> crate::reading::Finder {
        crate::files::reading::finder(home)
    }

    /// Checks the harnesses against the machine again with `catalog` from now on, on a client's
    /// `_ai.localix/harnesses/refresh`.
    pub fn serve_harnesses(&mut self, catalog: std::sync::Arc<crate::catalog::Catalog>) {
        self.catalog = Some(catalog);
    }

    /// Reads the daemon's own facts and log with `itself` from now on.
    pub fn serve_itself(&mut self, itself: crate::itself::Itself) {
        self.itself = Some(std::sync::Arc::new(itself));
    }

    /// Serves the devices calls with `keeper` from now on (`localixd serve`).
    pub fn serve_devices(&mut self, keeper: crate::devices::DevicesKeeper) {
        self.devices.serve(keeper);
    }

    /// Serves the account calls with `keeper`, and the machines' and the trust log's with the
    /// relay's client and the trust keeper while the relay is on, from now on (`localixd serve`).
    pub fn serve_account(
        &mut self,
        keeper: crate::account::AccountKeeper,
        relay: Option<crate::account::RelayParts>,
    ) {
        self.account.serve(keeper, relay, &mut self.tasks);
    }

    /// Carries the screens calls out with `twin` from now on (`localixd serve`).
    pub fn serve_screens(&mut self, twin: crate::twin::Twin) {
        self.screens.serve(twin);
    }

    /// Speaks with what `start` gives from now on (`localixd serve`): it is told where to post what
    /// comes of the core's calls.
    pub fn serve_voice(
        &mut self,
        start: impl FnOnce(
            tokio::sync::mpsc::Sender<localixd_core::VoiceEvent>,
        ) -> (crate::voice::Voice, localixd_core::VoiceFound),
    ) {
        self.voice.serve(start);
    }

    /// What there is to speak with, for the core as it starts.
    #[must_use]
    pub fn voice_found(&self) -> localixd_core::VoiceFound {
        self.voice.found()
    }

    /// Keeps each harness's process group with `groups` from now on (`crate::groups`).
    pub fn keep_groups(&mut self, groups: crate::groups::Keeper) {
        self.groups = groups;
    }
}
