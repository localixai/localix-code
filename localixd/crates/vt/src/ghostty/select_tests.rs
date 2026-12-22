//! What is copied of a selection: its lines, a wrapped one whole.

use crate::frame::Selecting;
use crate::ghostty::Core;
use localixd_contracts::time::Now;

#[test]
fn all_is_selected_and_wrapped_lines_copy_whole() {
    let mut core = Core::new(4, 10).unwrap();
    core.feed(b"a long line that wraps\r\nnext", Now::default());
    core.select_between(core.everything(), Selecting::Text);
    assert_eq!(
        core.selection_text().as_deref(),
        Some("a long line that wraps\nnext")
    );
}
