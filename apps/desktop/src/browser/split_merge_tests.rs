//! The documents and the chat of a session merged into one pane on a narrow window, and parted
//! again (`beside_chat`, `merged`).

use super::*;
use crate::layout::Tree;

#[test]
fn documents_beside_a_chat_need_room_for_a_settings_row_and_merge_under_it() {
    crate::kind::install(vec![crate::acp::Agents::open(|| None)]);
    // One document beside a chat: the document's 440, the line and the chat's 320.
    let mut tree = Tree::leaf("t1".to_string());
    assert!(tree.split(&"t1".to_string(), "c1".to_string(), true, true));
    assert_eq!(
        beside_chat(&tree),
        Some(DOCS_BESIDE_CHAT + GAP + CHAT_LEAST)
    );
    // Two documents side by side keep 440 together, never less than their own leasts.
    assert!(tree.split(&"t1".to_string(), "t2".to_string(), true, true));
    assert_eq!(
        beside_chat(&tree),
        Some(DOCS_BESIDE_CHAT + GAP + CHAT_LEAST)
    );
    // Nothing to merge without a chat, or with chats alone.
    assert_eq!(beside_chat(&Tree::leaf("t1".to_string())), None);
    let mut chats = Tree::leaf("c1".to_string());
    assert!(chats.split(&"c1".to_string(), "c2".to_string(), true, true));
    assert_eq!(beside_chat(&chats), None);
    // Merged under the need; parted only past it by `UNMERGE`, so a resize does not flicker.
    let need = Some(761.0);
    assert!(!merged(false, 761.0, need));
    assert!(merged(false, 760.0, need));
    assert!(merged(true, 761.0 + UNMERGE - 1.0, need));
    assert!(!merged(true, 761.0 + UNMERGE, need));
    assert!(!merged(true, 100.0, None));
}
