//! A folder a device could not be allowed whatever its real path is refused with no look at it: a
//! read of a share is a call to the machine that holds it, which a refused device must not cause.

use localixd_contracts::access::{Capability, Decision, DeviceGrant, PathFlavor};
use localixd_core::access::Settings;
use serde_json::json;

use crate::fixture::Daemon;
use crate::grants::{chat, device, owner};
use crate::refused;

const SHARE: &str = r"\\host\share\team";

/// A daemon on a machine that writes paths as Windows does.
fn windows() -> Daemon {
    Daemon::with(Settings {
        paths: PathFlavor::Windows,
        ..Settings::default()
    })
}

fn there(grant: DeviceGrant) -> DeviceGrant {
    DeviceGrant {
        paths: PathFlavor::Windows,
        ..grant
    }
}

/// What `files/list` of `root` is refused with, if it is, and the folders read for it.
fn listed(daemon: &mut Daemon, grant: DeviceGrant, root: &str) -> (Option<String>, Vec<String>) {
    let conn = daemon.client(there(grant));
    let params = json!({ "root": root, "path": "" });
    let req = daemon.send(conn, "_ai.localix/files/list", params);
    let error = daemon.outcome(conn, req).err();
    let said = error.map(|error| {
        assert_eq!(error["code"], -32003, "{error}");
        let (reason, capability) = refused(&error);
        format!("{reason} {capability}")
    });
    (said, daemon.links.asked())
}

#[test]
fn a_device_without_the_capability_has_no_folder_read_for_it() {
    let mut daemon = windows();
    let approver = device(
        &[(Capability::SessionsApprove, Decision::Allow)],
        None,
        None,
    );
    for root in [SHARE, r"C:\work"] {
        let refusal = Some("not-granted files.read".to_owned());
        assert_eq!(
            listed(&mut daemon, approver.clone(), root),
            (refusal, Vec::new())
        );
    }
    let conn = daemon.client(there(approver));
    let error = daemon.new_session(conn, SHARE, None).unwrap_err();
    assert_eq!(refused(&error), ("not-granted", "sessions.start"));
    let shell = json!({ "source": { "kind": "shell" }, "cwd": SHARE, "cols": 80, "rows": 24 });
    let req = daemon.send(conn, "_ai.localix/terminals/open", shell);
    let error = daemon.outcome(conn, req).unwrap_err();
    assert_eq!(refused(&error), ("not-granted", "terminals.shell"));
    assert_eq!(daemon.links.asked(), Vec::<String>::new());
}

#[test]
fn a_share_none_of_the_devices_folders_is_on_is_not_read() {
    let mut daemon = windows();
    let within = |folder: &str| chat(Some(vec![folder.to_owned()]), None);
    let refusal = || Some("not-granted files.read".to_owned());
    for folder in [r"C:\work", r"\\host\other", r"\\elsewhere\share"] {
        assert_eq!(
            listed(&mut daemon, within(folder), SHARE),
            (refusal(), Vec::new()),
            "{folder}"
        );
    }
    // On a share of its folders, and with no folders named, the real path decides as ever: a
    // folder beside the granted one is read, then refused.
    let read = || vec![SHARE.to_owned()];
    let (said, asked) = listed(&mut daemon, within(r"\\HOST\share\team"), SHARE);
    assert_eq!((said, asked.first()), (None, read().first()));
    let (said, asked) = listed(&mut daemon, within(r"\\host\share\mine"), SHARE);
    assert_eq!((said, asked), (refusal(), read()));
    let (said, asked) = listed(&mut daemon, owner(), SHARE);
    assert_eq!((said, asked.first()), (None, read().first()));
    // A folder on this machine may be a link to a granted one: it is read first.
    let (said, asked) = listed(&mut daemon, within(r"C:\work"), r"C:\elsewhere");
    assert_eq!((said, asked), (refusal(), vec![r"C:\elsewhere".to_owned()]));
}
