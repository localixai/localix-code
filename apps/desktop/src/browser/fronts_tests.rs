//! Which coding agent each terminal runs in front, by its program.

use super::Fronts;

#[test]
fn a_terminal_runs_an_agent_by_its_program_and_says_when_it_changes() {
    let fronts = Fronts::default();
    assert!(fronts.runs("t1", Some("claude")));
    assert_eq!(fronts.agent("t1"), Some("claude"));
    // The same again is no change; a shell in front is no agent.
    assert!(!fronts.runs("t1", Some("claude")));
    assert!(fronts.runs("t1", Some("zsh")));
    assert_eq!(fronts.agent("t1"), None);
    assert!(!fronts.runs("t1", None));
    assert!(fronts.runs("t2", Some("codex")) && fronts.agent("t2") == Some("codex"));
}
