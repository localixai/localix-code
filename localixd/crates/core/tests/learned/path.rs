//! The daemon's `PATH` read again (a client's refresh reads the login shell's anew): its new
//! folders are followed while a client listens, so an agent installed there later is heard, and
//! reading it starts no check of its own.

use localixd_contracts::time::Now;
use localixd_core::{Effect, Input, ReadCall, WatchCall};

use super::kit::{check, learning};

#[test]
fn a_path_read_again_follows_its_new_folders_and_checks_nothing() {
    let mut rig = learning(&["fake"], false);
    check(
        &mut rig,
        Input::Started {
            path: vec!["/opt/a".to_owned()],
        },
    );
    rig.client();
    let path = vec!["/opt/a".to_owned(), "/opt/b".to_owned()];
    let effects: Vec<Effect> = rig
        .core
        .on(Now::from_millis(rig.now), Input::Path { path })
        .collect();
    let followed: Vec<&str> = (effects.iter())
        .filter_map(|effect| {
            let Effect::Watch(WatchCall::FollowInstall { place }) = effect else {
                return None;
            };
            Some(place.as_str())
        })
        .collect();
    assert_eq!(followed, ["/opt/b"], "{effects:?}");
    assert!(
        !effects
            .iter()
            .any(|effect| matches!(effect, Effect::Read(_, ReadCall::Harnesses { .. }))),
        "{effects:?}"
    );
}
