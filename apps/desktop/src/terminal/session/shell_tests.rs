//! Tests of the shell's steps: a command's start and end, each counted once.

use super::super::super::daemon::Step::{Ended as End, Prompt, Started};
use super::Shell;

#[test]
fn a_command_is_running_from_its_start_to_its_end() {
    let mut shell = Shell::default();
    shell.step(Prompt);
    assert!(shell.running().is_none(), "a prompt starts no command");
    shell.step(Started);
    assert!(shell.running().is_some());
    shell.step(End(Some(2)));
    assert!(shell.running().is_none());
    let (count, ended) = shell.ended();
    assert_eq!(count, 1);
    assert_eq!(ended.unwrap().code, Some(2));
}

#[test]
fn an_end_counts_once_and_only_after_a_start() {
    let mut shell = Shell::default();
    for step in [Prompt, Started, Started, End(Some(0)), End(Some(0)), Prompt] {
        shell.step(step);
    }
    assert_eq!(shell.ended().0, 1);
    // A shell that says an end at every prompt ran nothing when Enter alone was pressed.
    for step in [End(Some(0)), Prompt, End(Some(0)), Prompt] {
        shell.step(step);
    }
    assert_eq!(shell.ended().0, 1);
}

#[test]
fn an_end_with_no_code_is_still_an_end() {
    let mut shell = Shell::default();
    shell.step(Started);
    shell.step(End(None));
    assert_eq!(shell.ended(), (1, shell.ended().1));
    assert_eq!(shell.ended().1.unwrap().code, None);
}

#[test]
fn each_prompt_the_shell_shows_is_counted_so_its_first_says_it_is_ready() {
    let mut shell = Shell::default();
    assert_eq!(shell.prompts(), 0);
    for step in [Prompt, Started, End(Some(0)), Prompt] {
        shell.step(step);
    }
    assert_eq!(shell.prompts(), 2);
}

#[test]
fn a_command_is_the_persons_when_their_own_keys_went_in_since_the_prompt() {
    let mut shell = Shell::default();
    for (typed, theirs) in [(Some(true), true), (Some(false), false), (None, false)] {
        shell.step(Prompt);
        if let Some(person) = typed {
            shell.typed_in(person);
        }
        shell.step(Started);
        // What is typed while it runs makes no command the person's.
        shell.typed_in(true);
        shell.step(End(Some(0)));
        assert_eq!(shell.theirs(), theirs, "typed {typed:?}");
    }
    // The person typed at a prompt, then an agent's line ran in the same breath: theirs too,
    // as both typed it.
    shell.step(Prompt);
    shell.typed_in(true);
    shell.typed_in(false);
    shell.step(Started);
    shell.step(End(Some(0)));
    assert!(shell.theirs());
}
