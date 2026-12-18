//! Tests of `clip`: a program's copy (OSC 52) is kept as its text when it is text and no longer
//! than a mebibyte, once; a read of the pasteboard is never answered; and the bell is heard once,
//! never from a sequence that only ends with BEL.

use super::super::Core;
use super::COPIED_MAX;
use crate::frame::Said;
use localixd_contracts::time::Now;

/// What the program copied since it was last asked, the last copy.
fn copied(core: &mut Core) -> Option<String> {
    (core.said().into_iter()).find_map(|said| {
        if let Said::Copied(text) = said {
            Some(text)
        } else {
            None
        }
    })
}

/// Whether the program rang the bell since it was last asked.
fn rang(core: &mut Core) -> bool {
    core.said().contains(&Said::Bell)
}

fn core() -> Core {
    match Core::new(5, 40) {
        Ok(core) => core,
        Err(why) => panic!("a core: {why}"),
    }
}

fn copy(text: &[u8]) -> Vec<u8> {
    let encoded = localixd_contracts::wire::base64::encode(text);
    format!("\x1b]52;c;{encoded}\x07").into_bytes()
}

#[test]
fn a_programs_copy_is_kept_once_as_its_text() {
    let mut core = core();
    core.feed(&copy(b"first"), Now::default());
    core.feed(&copy("Привет, terminal".as_bytes()), Now::default());
    assert_eq!(
        copied(&mut core).as_deref(),
        Some("Привет, terminal"),
        "the last"
    );
    assert_eq!(copied(&mut core), None, "taken once");
    assert_eq!(core.replies(), b"", "a copy is not answered");
}

#[test]
fn a_copy_past_a_mebibyte_or_not_text_is_dropped() {
    let mut core = core();
    core.feed(&copy(&vec![b'a'; COPIED_MAX + 1]), Now::default());
    assert_eq!(copied(&mut core), None, "too long");
    core.feed(&copy(&vec![b'a'; COPIED_MAX]), Now::default());
    assert_eq!(copied(&mut core).map(|text| text.len()), Some(COPIED_MAX));
    core.feed(&copy(&[0xff, 0xfe, 0x00]), Now::default());
    assert_eq!(copied(&mut core), None, "not text");
}

#[test]
fn a_read_of_the_pasteboard_is_never_answered() {
    let mut core = core();
    core.feed(b"\x1b]52;c;?\x07", Now::default());
    assert_eq!(core.replies(), b"");
    assert_eq!(copied(&mut core), None);
}

#[test]
fn the_bell_is_heard_once() {
    let mut core = core();
    assert!(!rang(&mut core));
    core.feed(b"\x1b]0;a title\x07", Now::default());
    assert!(!rang(&mut core), "BEL that ends a sequence is no bell");
    core.feed(b"done\x07\x07", Now::default());
    assert_eq!(core.said(), [Said::Bell], "two in one breath are one");
    assert!(!rang(&mut core), "taken once");
}

#[test]
fn foreign_clipboard_and_kitty_image_buffers_are_bounded() {
    let core = core();
    let max_clip: usize = core.get(ghostty_vt_sys::TerminalData::CLIPBOARD_WRITE_MAX_BYTES);
    assert_eq!(max_clip, COPIED_MAX);
    let kitty_limit: u64 = core.get(ghostty_vt_sys::TerminalData::KITTY_IMAGE_STORAGE_LIMIT);
    assert_eq!(kitty_limit, 0);
}
