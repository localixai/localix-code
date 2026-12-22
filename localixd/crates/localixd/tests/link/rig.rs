//! What every link case stands on: the relay (Localix Code's own, in the process) and the fake
//! issuer, the daemon's folder, its `serve`, and the steps most cases share (sign in so the machine
//! links, invite a browser with `devices add`, pair the browser over the relay).

use crate::browser::{Browser, Session};
use localixd_conformance::issuer::{self, Served};
use localixd_conformance::serve::{self, Admission, Linked, Ran, Serve};
use localixd_conformance::{Failure, Home, Options, Outcome, Relay, Trace, ensure};
use localixd_e2e::PairingCode;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// How long a link may take to come up.
pub(crate) const LINK_WITHIN: Duration = Duration::from_secs(20);

/// How long the fake issuer holds a device code's pending ask.
const HOLD: Duration = Duration::from_secs(5);

pub(crate) struct Rig {
    binary: PathBuf,
    pub(crate) relay: Relay,
    pub(crate) issuer: Served,
    // Dropped before the folder it runs in.
    serve: Option<Serve>,
    pub(crate) home: Home,
    /// The opened ACP of the streams a case keeps, for the recorded trace.
    pub(crate) trace: Trace,
    /// The loopback port the rig's `serve` listens on as well, once a case asked for one.
    port: Option<u16>,
    /// The network door's port, once a case asked for one.
    door: Option<u16>,
}

impl Rig {
    pub(crate) fn new(binary: &Path) -> Result<Self, Failure> {
        let issuer = issuer::serve(HOLD)?;
        Ok(Self {
            binary: binary.into(),
            relay: Relay::start(&Self::options(&issuer))?,
            issuer,
            serve: None,
            home: Home::new(),
            trace: Trace::default(),
            port: None,
            door: None,
        })
    }

    /// What the rig's relay is started with: the fake issuer's tokens, and the pages of the web
    /// cases' origin.
    fn options(issuer: &Served) -> Options {
        Options::new(issuer.url()).web(crate::web::ORIGIN)
    }

    /// The relay started again, before anything dialled it, its page's enrolment waiting at most
    /// `step` for each step and `whole` in all.
    pub(crate) fn enrolment_waits(&mut self, step: Duration, whole: Duration) -> Outcome {
        let options = Self::options(&self.issuer).enrolment_waits(step, whole);
        self.relay = Relay::start(&options)?;
        Ok(())
    }

    /// The rig's `serve` will listen on a free loopback TCP port too: its address.
    pub(crate) fn listen_locally(&mut self) -> Result<String, Failure> {
        let port = serve::free_port()?;
        self.port = Some(port);
        Ok(format!("127.0.0.1:{port}"))
    }

    /// The rig's `serve` will open the network door on a free port (`[listen] door`): its
    /// address.
    pub(crate) fn open_door(&mut self) -> Result<String, Failure> {
        let port = serve::free_port()?;
        self.door = Some(port);
        Ok(format!("127.0.0.1:{port}"))
    }

    /// The relay started again, before anything dialled it, taking at most `most` new
    /// enrolment requests of the account in its window.
    pub(crate) fn enrolment_requests(&mut self, most: usize) -> Outcome {
        let options = Self::options(&self.issuer).enrolment_requests(most);
        self.relay = Relay::start(&options)?;
        Ok(())
    }

    /// Starts `serve` in the rig's folder, set to sign in at the issuer and link to the relay,
    /// and to listen on the rig's port when a case asked for one.
    pub(crate) fn serve(&mut self) -> Outcome {
        let (issuer, relay) = (self.issuer.url(), self.relay.url());
        let linked = Linked {
            admission: Admission::Log,
            tcp: self.port,
            door: self.door,
        };
        serve::write_relay(&self.home, issuer, &relay, &linked)?;
        self.serve = Some(Serve::start(&self.binary, &self.home)?);
        Ok(())
    }

    /// Stops the rig's `serve`, its folder kept.
    pub(crate) fn stopped(&mut self) {
        self.serve = None;
    }

    /// Starts the rig's `serve` again in its folder, admitting by account now, remote access on.
    pub(crate) fn serve_by_account(&mut self) -> Outcome {
        self.stopped();
        let (issuer, relay) = (self.issuer.url(), self.relay.url());
        serve::write_relay(&self.home, issuer, &relay, &Linked::by(Admission::Account))?;
        self.serve = Some(Serve::start(&self.binary, &self.home)?);
        Ok(())
    }

    /// Starts another `serve` in `home`, set as the rig's, kept by the case.
    pub(crate) fn serve_in(&self, home: &Home) -> Result<Serve, Failure> {
        let (issuer, relay) = (self.issuer.url(), self.relay.url());
        serve::write_relay(home, issuer, &relay, &Linked::by(Admission::Log))?;
        Serve::start(&self.binary, home)
    }

    /// `localixd login --code` in `home`, approved at the issuer.
    pub(crate) fn sign_in(&self, home: &Home) -> Outcome {
        serve::sign_in(&self.binary, home, &self.issuer)
    }

    /// Runs `localixd <args>` in the rig's folder.
    pub(crate) fn command(&self, args: &[&str]) -> Result<Ran, Failure> {
        serve::run(&self.binary, &self.home, args)
    }

    /// A failure that quotes what `serve` logged.
    pub(crate) fn failed(&self, why: &str) -> Failure {
        self.serve
            .as_ref()
            .map_or_else(|| Failure(why.into()), |serve| serve.failed(why))
    }

    /// `serve` started and signed in, its link up and the machine the first device of the
    /// account's trust log, so the relay lets its streams through.
    pub(crate) fn linked(&mut self) -> Outcome {
        self.serve()?;
        self.sign_in(&self.home)?;
        self.relay.wait_link(1, LINK_WITHIN)?;
        self.relay.wait_trusted(1, LINK_WITHIN)
    }

    /// The daemon at work in the case.
    pub(crate) fn binary(&self) -> &Path {
        &self.binary
    }

    /// `localixd devices add --profile owner`: the code it shows for one browser, the person's
    /// own, which may do all a device may.
    pub(crate) fn invite(&self) -> Result<PairingCode, Failure> {
        let ran = self.command(&["devices", "add", "--profile", "owner"])?;
        let code = ran
            .stdout
            .lines()
            .chain(ran.stderr.lines())
            .find_map(|line| {
                line.split_once("type: ")
                    .map(|(_, code)| code.trim().to_owned())
            });
        let code = code.ok_or_else(|| Failure(format!("devices add: {ran:?}")))?;
        PairingCode::parse(&code).map_err(|error| Failure(format!("{code}: {error}")))
    }

    /// Linked, a browser invited, and that browser paired over the relay: its session, served
    /// as the device it became.
    pub(crate) fn paired(&mut self) -> Result<(Browser, Session), Failure> {
        self.linked()?;
        let code = self.invite()?;
        let mut browser = Browser::new()?;
        let session = browser.pair(self.relay.stream()?, &code)?.served()?;
        Ok((browser, session))
    }

    /// Keeps a session's opened messages in the case's trace.
    pub(crate) fn keep(&mut self, session: &Session) {
        for (direction, message) in &session.messages {
            self.trace.push(*direction, message.clone());
        }
    }
}

/// A browser's device as the daemon names one: `web-` and 8 lower-case hex.
pub(crate) fn is_web_device(device: Option<&str>) -> bool {
    device
        .and_then(|id| id.strip_prefix("web-"))
        .is_some_and(|hex| {
            hex.len() == 8
                && hex
                    .bytes()
                    .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
        })
}

/// What a `Ran` must be: exit 0.
pub(crate) fn ran_ok(ran: &Ran, what: &str) -> Outcome {
    ensure(ran.code == Some(0), || format!("{what}: {ran:?}"))
}
