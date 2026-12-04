//! What waits for the person, in a line of the window's state.

use super::waiting_line;

fn titles(n: usize) -> Vec<String> {
    (1..=n).map(|i| format!("Card c{i} in Review")).collect()
}

#[test]
fn nothing_waiting_says_so() {
    assert_eq!(waiting_line(&[]), "nothing for the person");
}

#[test]
fn a_few_are_named_and_the_rest_counted() {
    assert_eq!(
        waiting_line(&titles(2)),
        "Card c1 in Review; Card c2 in Review"
    );
    assert_eq!(
        waiting_line(&titles(5)),
        "Card c1 in Review; Card c2 in Review; Card c3 in Review; and 2 more"
    );
}
