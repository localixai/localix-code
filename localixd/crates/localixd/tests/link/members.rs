//! Another machine of the account as the trust cases use it (`docs/trust.md`): its own folder and
//! `serve` at the rig's issuer and relay, what it says of itself (`identity`, `devices trust --json`),
//! and the ways it becomes a device of the account: its code approved on the rig's machine by
//! the command line or by ACP, or an enrolment key the rig's machine made.

use crate::browser::{Attempt, Browser};
use crate::rig::{LINK_WITHIN, Rig, ran_ok};
use localixd_conformance::serve::{self, Acp, Login, Ran, Serve};
use localixd_conformance::{Closed, Failure, Home, Outcome, ensure};
use localixd_trust::{Hash, Head, LogId};
use serde_json::{Value, json};
use std::time::Duration;

/// A second machine: its folder and its `serve`, set as the rig's.
pub(crate) struct Machine {
    pub(crate) home: Home,
    serve: Option<Serve>,
}

impl Machine {
    /// Started, not yet signed in.
    pub(crate) fn started(rig: &Rig) -> Result<Self, Failure> {
        let home = Home::new();
        let serve = rig.serve_in(&home)?;
        Ok(Self {
            home,
            serve: Some(serve),
        })
    }

    /// Its `serve` stopped and started again, its folder kept.
    pub(crate) fn restarted(&mut self, rig: &Rig) -> Outcome {
        self.serve = None;
        self.serve = Some(rig.serve_in(&self.home)?);
        Ok(())
    }

    /// `localixd <args>` in its folder.
    pub(crate) fn run(&self, rig: &Rig, args: &[&str]) -> Result<Ran, Failure> {
        serve::run(rig.binary(), &self.home, args)
    }

    /// Its device, as `localixd identity` says it.
    pub(crate) fn device(&self, rig: &Rig) -> Result<String, Failure> {
        device_of(rig, &self.home)
    }

    /// `localixd login --code <extra>`, signed in at the rig's issuer and still following.
    pub(crate) fn login(&self, rig: &Rig, extra: &[&str]) -> Result<Login, Failure> {
        Login::start(rig.binary(), &self.home, &rig.issuer, (extra, &[]))
    }
}

/// A machine's device, as `localixd identity` in `home` says it.
pub(crate) fn device_of(rig: &Rig, home: &Home) -> Result<String, Failure> {
    serve::device(rig.binary(), home)
}

/// `localixd devices trust --json` in `home`: the trust log as the machine holds it.
pub(crate) fn state(rig: &Rig, home: &Home) -> Result<Value, Failure> {
    let ran = serve::run(rig.binary(), home, &["devices", "trust", "--json"])?;
    ran_ok(&ran, "devices trust --json")?;
    serde_json::from_str(&ran.stdout)
        .map_err(|error| Failure(format!("devices trust --json: {error}")))
}

/// Where the log stands as the machine in `home` holds it: what it says of it in a handshake.
pub(crate) fn head(rig: &Rig, home: &Home) -> Result<Head, Failure> {
    let held = state(rig, home)?;
    let read = || {
        Some(Head {
            log: Some(LogId::parse(held["logId"].as_str()?)?),
            seq: held["seq"].as_u64()?,
            head: Hash::parse(held["head"].as_str()?)?,
        })
    };
    read().ok_or_else(|| Failure(format!("no head: {held}")))
}

/// A stream to the rig's machine under `other`'s own Noise key, saying its log stands at `head`:
/// what a machine of the account opens, whatever it says of its log.
pub(crate) fn open_as(rig: &Rig, other: &Home, head: &Head) -> Result<Attempt, Failure> {
    let key = |home: &Home| {
        localixd::identity::read(home.path())
            .map_err(|error| Failure(error.to_string()))?
            .ok_or_else(|| Failure("no identity.key after serve".to_owned()))
    };
    let (theirs, ours) = (key(other)?, key(&rig.home)?.public());
    let stream = rig.relay.stream_to(&device_of(rig, &rig.home)?)?;
    let params = localixd_trust::payload::answer(head);
    Browser::with_keys(theirs, ours).open_saying(stream, &ours, &params)
}

/// The stream was refused, `4403` for `reason`.
pub(crate) fn closed_as(closed: &Closed, reason: &str) -> Outcome {
    let as_said = closed.code == 4403 && closed.reason == reason;
    ensure(as_said, || format!("{closed:?}, not 4403 {reason}"))
}

/// Waits until the machine in `home` stands as `standing` (`member`, `conflict`, …).
pub(crate) fn stands(rig: &Rig, home: &Home, standing: &str) -> Result<Value, Failure> {
    let mut last = Value::Null;
    let held = serve::eventually(LINK_WITHIN, || {
        last = state(rig, home).unwrap_or(Value::Null);
        last["standing"] == standing
    });
    ensure(held, || format!("not {standing}: {last}"))?;
    Ok(last)
}

/// `localixd devices requests --json` on the rig's machine, once it lists one request ready for
/// its code: the newcomer's keys taken, so both sides have the same six digits.
pub(crate) fn one_request(rig: &Rig) -> Result<Value, Failure> {
    let (mut last, mut said) = (Value::Null, String::new());
    let listed = serve::eventually(LINK_WITHIN, || {
        let ran = rig.command(&["devices", "requests", "--json"]);
        said = format!("{ran:?}");
        last = ran
            .ok()
            .and_then(|ran| serde_json::from_str(&ran.stdout).ok())
            .unwrap_or(Value::Null);
        last["requests"]
            .as_array()
            .is_some_and(|all| all.len() == 1 && all[0]["ready"] == true)
    });
    ensure(listed, || format!("no request listed: {said}"))?;
    Ok(last["requests"][0].clone())
}

/// The other machine signs in, its request is shown on the rig's machine, and the code it then
/// shows: the login, still waiting, and the code.
pub(crate) fn asked(rig: &Rig, other: &Machine) -> Result<(Login, String), Failure> {
    let mut login = other.login(rig, &[])?;
    let asks = login.next(|line| line.starts_with("This machine asks to join").then_some(()));
    ensure(asks.is_some(), || {
        format!("no request: {:?}", login.heard())
    })?;
    one_request(rig)?;
    let code = login.code()?;
    Ok((login, code))
}

/// The login ended well: the machine is a device of the account.
pub(crate) fn joined(login: Login) -> Outcome {
    let ended = login.ended()?;
    let said = |start: &str| ended.said.iter().any(|line| line.starts_with(start));
    ensure(
        ended.code == Some(0)
            && said("This machine is a device of the account.")
            && said("Trust log "),
        || format!("login ended {ended:?}"),
    )
}

/// A second machine of the rig's account, let in by its code typed on the rig's machine.
pub(crate) fn approved(rig: &Rig) -> Result<Machine, Failure> {
    let other = Machine::started(rig)?;
    let (login, code) = asked(rig, &other)?;
    let approved = rig.command(&["devices", "approve", &code])?;
    ran_ok(&approved, "devices approve")?;
    joined(login)?;
    caught_up(rig, &other)?;
    Ok(other)
}

/// `localixd devices enroll-key --label <label>` on the rig's machine: the key, shown once.
pub(crate) fn enroll_key(rig: &Rig, label: &str) -> Result<String, Failure> {
    enroll_key_in(rig, &rig.home, label)
}

/// [`enroll_key`], made on the machine in `home`.
pub(crate) fn enroll_key_in(rig: &Rig, home: &Home, label: &str) -> Result<String, Failure> {
    let args = ["devices", "enroll-key", "--label", label];
    let ran = serve::run(rig.binary(), home, &args)?;
    ran_ok(&ran, "devices enroll-key")?;
    let key = ran
        .stdout
        .lines()
        .next()
        .map(str::trim)
        .filter(|key| !key.is_empty());
    key.map(str::to_owned)
        .ok_or_else(|| Failure(format!("enroll-key: {ran:?}")))
}

/// A second machine of the rig's account, let in by an enrolment key with no code.
pub(crate) fn keyed(rig: &Rig) -> Result<Machine, Failure> {
    let key = enroll_key(rig, "ci")?;
    let other = Machine::started(rig)?;
    let login = other.login(rig, &["--enroll-key", &key])?;
    let ended = login.ended()?;
    ensure(ended.code == Some(0), || {
        format!("login --enroll-key ended {ended:?}")
    })?;
    stands(rig, &other.home, "member")?;
    caught_up(rig, &other)?;
    Ok(other)
}

/// Waits until the rig's machine holds the log `other` holds: the entry that let `other` in is
/// read on the rig's machine a moment after the relay took it.
pub(crate) fn caught_up(rig: &Rig, other: &Machine) -> Outcome {
    let theirs = state(rig, &other.home)?["seq"].clone();
    let mut ours = Value::Null;
    let held = serve::eventually(LINK_WITHIN, || {
        ours = state(rig, &rig.home).map_or(Value::Null, |state| state["seq"].clone());
        ours == theirs
    });
    ensure(held, || {
        format!("the rig's machine holds {ours}, the other {theirs}")
    })
}

/// An ACP `initialize` as a v2 client says it.
pub(crate) fn initialize() -> String {
    let capabilities = json!({ "_meta": localixd_contracts::meta::advertisement() });
    let info = json!({ "name": "trust-test", "version": "0" });
    json!({ "jsonrpc": "2.0", "id": 0, "method": "initialize",
            "params": { "protocolVersion": 2, "capabilities": capabilities, "info": info } })
    .to_string()
}

/// `localixd acp --machine <device>` from `home`: what it answered `initialize`.
pub(crate) fn reach(rig: &Rig, home: &Home, device: &str) -> Result<Value, Failure> {
    let args = ["acp", "--machine", device];
    let answer = serve::first_answer(rig.binary(), home, &args, &initialize())?;
    serde_json::from_str(&answer).map_err(|error| Failure(format!("acp --machine: {error}")))
}

/// An ACP client of the rig's `serve`, as an app on the machine holds one.
pub(crate) fn client(rig: &Rig) -> Result<Acp, Failure> {
    Acp::start(rig.binary(), &rig.home, &["acp"])
}

/// How long a cut connection may take to be seen ended.
pub(crate) const CUT_WITHIN: Duration = Duration::from_secs(20);
