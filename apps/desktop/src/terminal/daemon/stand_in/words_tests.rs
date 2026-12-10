//! Tests of how the stand-in's shell reads a line.

use std::collections::HashMap;

use super::{Step, printf, steps, words};

fn run(step: &str) -> Step {
    Step::Run(step.to_owned())
}

#[test]
fn a_line_is_cut_into_steps_outside_quotes_and_a_read_loop_is_kept_whole() {
    assert_eq!(
        steps("printf 'a; b'; sleep 1 && exit 3"),
        [run("printf 'a; b'"), run("sleep 1"), run("exit 3")]
    );
    assert_eq!(
        steps("printf \"ready> \"; while read x; do echo got-$x; done"),
        [
            run("printf \"ready> \""),
            Step::Loop {
                name: "x".into(),
                body: vec![run("echo got-$x")]
            }
        ]
    );
}

#[test]
fn words_lose_their_quotes_and_take_the_variables_outside_single_ones() {
    let vars = HashMap::from([("n".to_owned(), "bob".to_owned())]);
    assert_eq!(words("echo hello $n", &vars), ["echo", "hello", "bob"]);
    assert_eq!(
        words("printf '$n' \"$n!\" ''", &vars),
        ["printf", "$n", "bob!", ""]
    );
    assert_eq!(words("sh -c 'exit 0'", &vars), ["sh", "-c", "exit 0"]);
}

#[test]
fn printf_reads_its_escapes_and_fills_its_places() {
    let args = ["7".to_owned()];
    assert_eq!(printf("ready %s\\n", &args), "ready 7\n");
    assert_eq!(printf("pane\\t%d", &[]), "pane\t");
}

#[test]
fn a_command_put_in_the_background_is_a_step_of_its_own() {
    let steps = steps("sleep 30 & echo pid=$!");
    assert_eq!(
        steps,
        [
            Step::Run("sleep 30 &".into()),
            Step::Run("echo pid=$!".into())
        ]
    );
}
