//! A change whose device's grant changed while its root was read is decided by the grant now: a
//! device narrowed out of the folder is refused, one that left has nothing made, and a read, which
//! the gate let through, goes on.

use localixd_contracts::access::DeviceGrant;
use serde_json::json;

use super::{answer, answers, caller, parsed, reads, taken, world, write};
use crate::files::{Call, Files};
use crate::io::{FolderRead, ReadAnswer, ReadCall};
use crate::machine::Machine as _;
use crate::{ConnId, World};

/// Runs `call` from connection 1, `meanwhile` done to the world while its root is read: whether
/// the shell was asked for it, and the code it was refused with.
fn ended(call: Call, meanwhile: impl FnOnce(&mut World)) -> (bool, Option<i32>) {
    let (mut files, mut world) = (Files::default(), world());
    files.call(&mut world, caller(1, 1), call);
    let effects = taken(&mut world);
    let (_, _, waiting) = reads(&mut world, &effects).remove(0);
    meanwhile(&mut world);
    let real = ReadAnswer::Folder(FolderRead::Real("/work".to_owned()));
    answer(&mut files, &mut world, waiting, real);
    let effects = taken(&mut world);
    let refused = answers(&effects).pop().and_then(|(_, result)| result.err());
    let sent = reads(&mut world, &effects);
    let asked = (sent.iter()).any(|(_, call, _)| matches!(call, ReadCall::Files(_)));
    (asked, refused.map(|error| i32::from(error.code)))
}

fn narrow(world: &mut World) {
    let elsewhere = DeviceGrant {
        folders: Some(vec!["/elsewhere".to_owned()]),
        ..DeviceGrant::owner()
    };
    world.peers.regrant(ConnId::new(1), elsewhere);
}

fn leave(world: &mut World) {
    world.peers.close(ConnId::new(1));
}

#[test]
fn a_change_is_made_only_for_a_device_that_may_make_it_once_its_root_is_read() {
    let mkdir = || {
        parsed(
            "_ai.localix/files/mkdir",
            json!({ "root": "/work", "path": "a" }),
        )
    };
    for call in [|| write("a.txt", None), mkdir] {
        assert_eq!(ended(call(), |_| {}), (true, None));
        assert_eq!(ended(call(), narrow), (false, Some(-32003)));
        assert_eq!(ended(call(), leave), (false, None));
    }
    let list = parsed("_ai.localix/files/list", json!({ "root": "/work" }));
    assert_eq!(ended(list, narrow), (true, None));
}
