//! Tests of the stand-in's small shell: what it prints, marks and waits for.

use std::time::Duration;

use super::{Mark, Program};

fn screen(program: &Program) -> String {
    program.screen(40).0.join("\n")
}

#[test]
fn a_shell_prompts_runs_a_line_and_marks_each_step() {
    let mut shell = Program::new(None, None, &[], 70);
    assert_eq!(shell.marks(), [Mark::Prompt]);
    assert_eq!(shell.front(), (70, vec!["zsh".to_owned()]));
    shell.typed("echo hi\r");
    assert_eq!(screen(&shell), "$ echo hi\nhi\n$ ");
    assert_eq!(shell.marks(), [Mark::Started, Mark::Ended(0), Mark::Prompt]);
    shell.typed("sleep 30\r");
    assert_eq!(
        shell.front(),
        (71, vec!["sleep".to_owned(), "30".to_owned()])
    );
    assert_eq!(shell.sleeps(), Some(Duration::from_secs(30)));
    shell.typed("\u{3}");
    assert_eq!(
        shell.marks(),
        [Mark::Started, Mark::Ended(130), Mark::Prompt]
    );
    shell.typed("exit 4\r");
    assert_eq!(shell.ended(), Some(4));
}

#[test]
fn a_command_runs_to_its_end_reading_what_is_typed() {
    let program = r#"sh -c 'printf "name? "; read n; echo hello $n; sleep 1; exit 3'"#;
    let mut run = Program::new(Some(program), Some("before"), &[], 80);
    assert_eq!(screen(&run), "before\nname? ");
    run.typed("bob\r");
    assert!(
        screen(&run).ends_with("name? bob\nhello bob\n"),
        "{}",
        screen(&run)
    );
    assert_eq!(
        (run.sleeps(), run.ended()),
        (Some(Duration::from_secs(1)), None)
    );
    run.woke();
    assert_eq!(run.ended(), Some(3));
    assert!(run.marks().is_empty());
}

#[test]
fn a_read_loop_answers_each_line_and_cat_echoes_until_the_input_ends() {
    let mut run = Program::new(
        Some(r#"printf "ready> "; while read x; do echo got-$x; done"#),
        None,
        &[],
        9,
    );
    run.typed("a\rb\r");
    assert_eq!(screen(&run), "ready> a\ngot-a\nb\ngot-b\n");
    let mut cat = Program::new(Some("cat"), None, &[], 9);
    cat.typed("one\r\u{4}");
    assert_eq!(
        (screen(&cat), cat.ended()),
        ("one\none\n".to_owned(), Some(0))
    );
}

#[test]
fn a_program_it_does_not_know_runs_until_closed_and_the_screen_clears() {
    let mut run = Program::new(Some("seq 1 3; exec python3 -q"), None, &[], 9);
    run.typed("x");
    assert_eq!((screen(&run), run.ended()), ("1\n2\n3\nx".to_owned(), None));
    assert_eq!(run.text(), "1\n2\n3\nx");
    run.clear(1);
    assert_eq!(screen(&run), "x");
}

#[test]
fn the_stand_in_agent_waits_for_a_line_under_its_name_or_ends_at_once_as_told() {
    let mut shell = Program::new(None, None, &[], 70);
    shell.typed("claude --resume x\r");
    assert_eq!(shell.front().1, ["claude", "--resume", "x"]);
    assert!(shell.sleeps().is_some());
    shell.woke();
    assert_eq!(shell.at_work(), Some(true));
    shell.typed("\r");
    assert_eq!(shell.front().1, ["zsh"]);
    assert!(screen(&shell).contains("stand-in claude --resume x\nready\n"));
    let exit = [(super::AGENT_EXIT.to_owned(), "1".to_owned())];
    let mut ends = Program::new(None, None, &exit, 80);
    ends.typed("claude\r");
    assert_eq!(ends.front().1, ["zsh"]);
    assert!(ends.marks().contains(&Mark::Ended(1)));
}
