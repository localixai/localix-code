//! A read of a slice (`offset`, `length`): only of the file's bytes, so refused without `bytes`;
//! with them, the shell is asked for that slice alone, `length` at most `FILE_READ_BYTES` (its
//! default) and past it refused by the contract.

use localixd_contracts::ext::files::{FILE_READ_BYTES, ReadLength};
use serde_json::json;

use super::parsed;
use crate::files::{Call, call::Then};
use crate::io::{FileRead, FilesOp, ReadSlice};
use crate::route::{Family, Parsed};

fn refused(params: serde_json::Value) -> i32 {
    match Call::parse("_ai.localix/files/read", params) {
        Parsed::Mine(Err(error)) => i32::from(error.code),
        Parsed::Mine(Ok(call)) => panic!("taken: {call:?}"),
        Parsed::Other(_) => panic!("not the files family's"),
    }
}

fn slice_of(params: serde_json::Value) -> Option<ReadSlice> {
    match Then::from(parsed("_ai.localix/files/read", params)) {
        Then::Op(FilesOp::Read { read, .. }) => match read {
            FileRead::Slice(slice) => Some(slice),
            FileRead::Whole { bytes } => {
                assert!(bytes);
                None
            }
        },
        other @ (Then::Op(_) | Then::Watch | Then::Unwatch) => panic!("not a read: {other:?}"),
    }
}

#[test]
fn a_slice_is_of_bytes_only_and_at_most_the_read_limit() {
    let at = json!({ "root": "/w", "path": "v.mp4" });
    let with = |extra: serde_json::Value| {
        let mut params = at.clone();
        params
            .as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        params
    };
    assert_eq!(
        refused(with(json!({ "offset": 0 }))),
        -32602,
        "no bytes asked"
    );
    assert_eq!(
        refused(with(json!({ "length": 10, "bytes": false }))),
        -32602
    );
    let too_long = json!({ "bytes": true, "length": FILE_READ_BYTES + 1 });
    assert_eq!(refused(with(too_long)), -32602, "past the limit");
    assert_eq!(refused(with(json!({ "bytes": true, "length": 0 }))), -32602);
    let from = slice_of(with(json!({ "bytes": true, "offset": 5 })));
    assert_eq!(
        from,
        Some(ReadSlice {
            offset: 5,
            length: ReadLength::constant::<FILE_READ_BYTES>()
        })
    );
    let sized = slice_of(with(json!({ "bytes": true, "length": 7 })));
    assert_eq!(
        sized,
        Some(ReadSlice {
            offset: 0,
            length: ReadLength::constant::<7>()
        })
    );
    assert_eq!(
        slice_of(with(json!({ "bytes": true }))),
        None,
        "the whole file"
    );
}
