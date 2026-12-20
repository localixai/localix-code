//! The property any bytes a peer could send are held to (V5), shared by the fuzz target
//! `channels_records` and the stable test that runs it over seeds: nothing panics; a frame that is
//! read is written back as the very bytes it was read from; a record a session takes leaves it
//! consistent (no more channels than the bound); the messages reader holds no more than a
//! message's bound.

use localixd_channels::message::{MESSAGE_MOST, Reader};
use localixd_channels::{CHANNELS_MOST, Frame, Role, Session};

/// Runs the property over `data`.
pub(crate) fn records(data: &[u8]) {
    let mut rest = data;
    while let Ok((frame, after)) = Frame::read(rest) {
        let used = rest.len() - after.len();
        let mut written = Vec::new();
        frame.write(&mut written).expect("a frame read is written");
        assert_eq!(
            written.as_slice(),
            &rest[..used],
            "a frame reads back as its bytes"
        );
        rest = after;
    }
    for role in [Role::Device, Role::Machine] {
        let mut session = Session::new(role);
        for record in data.split(|b| *b == 0xFF) {
            if session.receive(record).is_err() {
                break;
            }
            assert!(session.open_channels() <= CHANNELS_MOST);
            while session.next_record().is_some() {}
        }
    }
    let mut reader = Reader::default();
    for piece in data.chunks(97) {
        if reader.take(piece).is_err() {
            break;
        }
        assert!(reader.held() <= MESSAGE_MOST + 5);
    }
}
