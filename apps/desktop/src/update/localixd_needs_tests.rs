//! The keeper and the version its chats need: an older copy, and a latest release older still,
//! never leave a chat on a daemon older than its contract.

use super::fetched::tests::{key, published};
use super::tests::{needing, program};
use super::*;
use crate::fetch::tests::folder;

// A copy older than the chats need is replaced by the version they need, also while the latest
// release is older still (a release of the app needs its daemon released first, but the app
// never installs a daemon older than its contract).
#[test]
fn an_older_copy_is_replaced_by_the_version_the_chats_need_not_an_older_latest() {
    let dir = folder("daemon-needed");
    let (private, public) = key(&dir);
    published(&dir, "0.2.0", "0.2.0", &private);
    let releases = published(&dir, "0.1.0", "0.1.0", &private);
    let home = dir.join("home");
    program(&home.join(".localixd/bin/localixd-0.1.0"), "0.1.0");
    let daemon = needing(&home, &releases, &public, Version(0, 2, 0));
    let found = daemon.ready(None, &|_| {}).unwrap();
    assert_eq!(found.version, Some(Version(0, 2, 0)));
    let link = std::fs::read_link(&found.program).unwrap();
    assert_eq!(link, Path::new("localixd-0.2.0"));
    std::fs::remove_dir_all(&dir).unwrap();
}
