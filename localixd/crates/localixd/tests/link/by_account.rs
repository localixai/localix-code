//! Admission by account and remote access (`docs/link.md`, "Admission by account or by the log",
//! "Remote access"): two machines of one account, each `admission = "account"` with remote access
//! on, reach each other with no code and no approval, and neither writes the account's trust
//! log; the device the relay brought is kept as `acct-<hex>` with a terminal on its line. Turning
//! remote access off closes the link and leaves the machine signed in; on, it links again. A
//! guest the relay brings with no token (`/v1/reach/<device>`) is no device of the account: its
//! fresh key is refused as any unknown key is (`docs/link.md`, "Whose a stream is"), and so is
//! the key of a device let in as a member, tried again as a guest: being of the account is the
//! condition of each stream, not a standing the device keeps. A trust log kept from before is of
//! the account it was read for: signed in to another one, the machine drops it.

use crate::browser::{Attempt, Browser};
use crate::members::{device_of, head, keyed, open_as, reach};
use crate::rig::{LINK_WITHIN, Rig, ran_ok};
use crate::web::account;
use localixd_conformance::relay::page::Page;
use localixd_conformance::serve::{self, Admission, Linked, Serve};
use localixd_conformance::{Failure, Home, Outcome, ensure};
use serde_json::Value;

/// A machine of the rig's account in `home`, by account, remote access on, signed in.
fn by_account(rig: &Rig, home: &Home) -> Result<Serve, Failure> {
    let linked = Linked::by(Admission::Account);
    serve::write_relay(home, rig.issuer.url(), &rig.relay.url(), &linked)?;
    let started = Serve::start(rig.binary(), home)?;
    rig.sign_in(home)?;
    Ok(started)
}

/// The row the relay keeps of the account's one machine (`GET /v1/computers`), as a page of the
/// account reads it.
fn row(rig: &Rig) -> Result<Value, Failure> {
    let page = Page::new(&rig.relay, &account(rig)?, 300, 40);
    let (status, answer) = page.http("GET", "/v1/computers", None, "")?;
    let body = answer.split("\r\n\r\n").nth(1).unwrap_or_default();
    let rows: Vec<Value> = serde_json::from_str(body)
        .map_err(|error| Failure(format!("GET /v1/computers: {status}: {error}: {answer}")))?;
    let [row] = rows.as_slice() else {
        return Err(Failure(format!("not one computer: {rows:?}")));
    };
    Ok(row.clone())
}

/// "every device signed in to the same account reaches it, with no code and no approval"
pub(crate) fn link_by_account_machines_reach_each_other_unapproved(rig: &mut Rig) -> Outcome {
    let _ours = by_account(rig, &rig.home)?;
    rig.relay.wait_link(1, LINK_WITHIN)?;
    let other = Home::new();
    let _theirs = by_account(rig, &other)?;
    rig.relay.wait_link(2, LINK_WITHIN)?;
    let ours = device_of(rig, &rig.home)?;
    let answer = reach(rig, &other, &ours)?;
    ensure(answer.get("result").is_some(), || {
        format!("acp --machine by account: {answer}")
    })?;
    for home in [&rig.home, &other] {
        let log = home.path().join("trust").join("log.json");
        ensure(!log.exists(), || {
            format!("a trust log was written: {}", log.display())
        })?;
    }
    let devices = std::fs::read_to_string(rig.home.path().join("devices.json")).unwrap_or_default();
    ensure(devices.contains("\"acct-"), || {
        format!("devices.json: {devices}")
    })?;
    let access = std::fs::read_to_string(rig.home.path().join("access.toml")).unwrap_or_default();
    ensure(access.contains("terminals.shell"), || {
        format!("access.toml: {access}")
    })
}

/// "off, it tells the relay, then closes the link; on, it links again": the relay's row of the
/// machine says each.
pub(crate) fn link_by_account_remote_off_closes_and_on_links_again(rig: &mut Rig) -> Outcome {
    let ours = by_account(rig, &rig.home)?;
    rig.relay.wait_link(1, LINK_WITHIN)?;
    let linked = row(rig)?;
    ensure(linked["remote"] == true, || format!("linked: {linked}"))?;
    let off = rig.command(&["remote", "off"])?;
    ran_ok(&off, "remote off")?;
    ensure(off.stdout.contains("Remote access is off"), || {
        format!("{off:?}")
    })?;
    let closed = serve::eventually(LINK_WITHIN, || rig.relay.links_open() == 0);
    ensure(closed, || {
        "the link stayed open with remote access off".to_owned()
    })?;
    // The relay took the word (`PUT /v1/machines/self`): its row of the machine says so.
    let told = serve::eventually(LINK_WITHIN, || {
        row(rig).is_ok_and(|row| row["remote"] == false && row["online"] == false)
    });
    ensure(told, || {
        format!("the row: {:?}; serve.log: {}", row(rig), ours.logged())
    })?;
    let account = rig.command(&["account"])?;
    ensure(account.stdout.starts_with("Signed in as"), || {
        format!("{account:?}")
    })?;
    ran_ok(&rig.command(&["remote", "on"])?, "remote on")?;
    rig.relay.wait_link(2, LINK_WITHIN)?;
    let back = row(rig)?;
    ensure(back["remote"] == true, || format!("linked again: {back}"))?;
    let status = rig.command(&["remote", "status"])?;
    let up = serve::eventually(LINK_WITHIN, || {
        rig.command(&["remote", "status"])
            .is_ok_and(|ran| ran.stdout.contains("reach this computer"))
    });
    ensure(up, || format!("remote status: {status:?}"))
}

/// "a guest dials `/v1/reach/<device>` of an account-admission machine with a fresh key and is
/// refused": the relay marks its stream `guest`, so the machine keeps no device for it
pub(crate) fn link_by_account_a_guests_fresh_key_is_refused(rig: &mut Rig) -> Outcome {
    let _ours = by_account(rig, &rig.home)?;
    rig.relay.wait_link(1, LINK_WITHIN)?;
    let identity = localixd::identity::read(rig.home.path())
        .map_err(|error| Failure(error.to_string()))?
        .ok_or_else(|| Failure("no identity.key after serve".to_owned()))?;
    let mut guest = Browser::new()?;
    guest.pinned = Some(identity.public());
    let closed = guest.open(rig.relay.stream()?)?.closed()?;
    ensure(
        closed.code == 4403 && closed.reason == "unknown_key",
        || format!("the guest's stream: {closed:?}, not 4403 unknown_key"),
    )?;
    let devices = std::fs::read_to_string(rig.home.path().join("devices.json")).unwrap_or_default();
    ensure(!devices.contains("\"acct-"), || {
        format!("a guest was kept as a device of the account: {devices}")
    })?;
    // This relay says whose each stream is, so the machine does not say it is an older one.
    let status = rig.command(&["remote", "status"])?;
    ensure(!status.stdout.contains("by account yet"), || {
        format!("remote status: {status:?}")
    })
}

/// A machine that joined a trust log and admits by account since: signed in to the same account
/// again, the log's devices have their roles still; signed in to another, they are let in no more.
pub(crate) fn link_by_account_a_former_accounts_log_is_dropped(rig: &mut Rig) -> Outcome {
    rig.linked()?;
    let other = keyed(rig)?;
    let device = other.device(rig)?;
    let set = rig.command(&["devices", "set", &device, "--profile", "owner"])?;
    ran_ok(&set, "devices set")?;
    let held = head(rig, &rig.home)?;
    rig.serve_by_account()?;
    // The link is up a moment after the sign-in: the stream is tried until it is as `wanted`.
    let opens = |rig: &Rig, wanted: fn(&Attempt) -> bool| {
        let mut last = "no stream".to_owned();
        let as_wanted = serve::eventually(LINK_WITHIN, || match open_as(rig, &other.home, &held) {
            Ok(attempt) => {
                last = match &attempt {
                    Attempt::Served(session) => format!("served {}", session.initialized),
                    Attempt::Closed(closed) => format!("{closed:?}"),
                };
                wanted(&attempt)
            }
            Err(Failure(why)) => {
                last = why;
                false
            }
        });
        ensure(as_wanted, || last)
    };
    ran_ok(&rig.command(&["logout"])?, "logout")?;
    rig.sign_in(&rig.home)?;
    opens(rig, |attempt| matches!(attempt, Attempt::Served(_)))?;

    ran_ok(&rig.command(&["logout"])?, "logout")?;
    rig.issuer.with(|issuer| issuer.sign_in_as("another"));
    rig.sign_in(&rig.home)?;
    opens(
        rig,
        |attempt| matches!(attempt, Attempt::Closed(closed) if closed.reason == "unknown_key"),
    )?;
    let log = rig.home.path().join("trust").join("log.json");
    let log = std::fs::read_to_string(log).unwrap_or_default();
    ensure(!log.contains(&device), || format!("log.json: {log}"))
}

/// The key of a machine let in as a member, tried again as a guest (`/v1/reach/<device>`, no
/// token): refused as an unknown key, though its device is kept.
pub(crate) fn link_by_account_a_members_key_as_a_guest_is_refused(rig: &mut Rig) -> Outcome {
    let _ours = by_account(rig, &rig.home)?;
    rig.relay.wait_link(1, LINK_WITHIN)?;
    let other = Home::new();
    let _theirs = by_account(rig, &other)?;
    rig.relay.wait_link(2, LINK_WITHIN)?;
    let answer = reach(rig, &other, &device_of(rig, &rig.home)?)?;
    ensure(answer.get("result").is_some(), || {
        format!("acp --machine as a member: {answer}")
    })?;
    let key = |home: &Home| {
        localixd::identity::read(home.path())
            .map_err(|error| Failure(error.to_string()))?
            .ok_or_else(|| Failure("no identity.key after serve".to_owned()))
    };
    let (theirs, ours) = (key(&other)?, key(&rig.home)?);
    let guest = Browser::with_keys(theirs, ours.public());
    // The first link is this machine's.
    let closed = guest.open(rig.relay.stream_via(1)?)?.closed()?;
    ensure(
        closed.code == 4403 && closed.reason == "unknown_key",
        || format!("the member's key as a guest: {closed:?}, not 4403 unknown_key"),
    )?;
    let devices = std::fs::read_to_string(rig.home.path().join("devices.json")).unwrap_or_default();
    ensure(devices.contains("\"acct-"), || {
        format!("the member's device was not kept: {devices}")
    })
}
