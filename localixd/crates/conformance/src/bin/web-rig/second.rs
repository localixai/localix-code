//! The rig's second machine, started only when a test asks for it (`{"addMachine":{}}`), so the
//! tests that need one do not make every other pay for it. It is another folder and `serve` at
//! the same issuer and relay, joined to the account as a person joins one: it signs in, asks, and
//! its code is approved on the first machine. Every device of the account has the role `owner`
//! there (`[defaults] account_profile`), so the page the first machine let in reaches it too, as
//! a person who gave their browser its role on each machine. Then a command of the daemon's can
//! be run in it (`{"second":["devices","remove","<id>"]}`), as it is in the first.

use localixd_conformance::issuer::Served;
use localixd_conformance::serve::{self, Admission, Linked, Login, Serve};
use localixd_conformance::{Failure, Home};
use serde_json::{Value, json};
use std::path::Path;

/// The second machine while it runs: its `serve` ends before its folder goes, as the fields are
/// dropped in their order.
pub(crate) struct Second {
    _serve: Serve,
    home: Home,
}

/// What the first machine is asked while the second joins.
pub(crate) trait First {
    /// The first machine's requests once one is ready to approve.
    fn requests(&self) -> Result<Value, Failure>;
    /// One of the first machine's commands: its exit code and what it printed.
    fn command(&self, args: &[&str]) -> Result<Value, Failure>;
}

impl Second {
    /// Started at the rig's issuer and relay, signed in, approved on `first`; its device id.
    pub(crate) fn join(
        daemon: &Path,
        issuer: &Served,
        relay: &str,
        first: &impl First,
    ) -> Result<(Self, String), Failure> {
        let home = Home::new();
        let access = "[defaults]\naccount_profile = \"owner\"\n";
        std::fs::write(home.path().join("access.toml"), access)
            .map_err(|error| Failure(format!("access.toml: {error}")))?;
        serve::write_relay(&home, issuer.url(), relay, &Linked::by(Admission::Log))?;
        let started = Serve::start(daemon, &home)?;
        let mut login = Login::start(daemon, &home, issuer, (&[], &[]))?;
        let asks = login.next(|line| line.starts_with("This machine asks to join").then_some(()));
        asks.ok_or_else(|| Failure(format!("no request: {:?}", login.heard())))?;
        first.requests()?;
        let code = login.code()?;
        let approved = first.command(&["devices", "approve", &code])?;
        if approved["code"] != 0 {
            return Err(Failure(format!("approve: {approved}")));
        }
        let ended = login.ended()?;
        if ended.code != Some(0) {
            return Err(Failure(format!(
                "the second machine's login ended {ended:?}"
            )));
        }
        let device = serve::device(daemon, &home)?;
        let second = Self {
            _serve: started,
            home,
        };
        Ok((second, device))
    }

    /// A folder `name` in its work folder, made as a person makes one: its real path.
    pub(crate) fn folder(&self, name: &str) -> Result<Value, Failure> {
        let path = self.home.work().join(name);
        std::fs::create_dir_all(&path).map_err(|error| Failure(error.to_string()))?;
        Ok(json!(path))
    }

    /// `localixd <args>` in its folder.
    pub(crate) fn command(&self, daemon: &Path, args: &[&str]) -> Result<Value, Failure> {
        Ok(serve::run(daemon, &self.home, args)?.json())
    }
}
