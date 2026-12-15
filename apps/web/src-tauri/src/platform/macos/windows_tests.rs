//! A new window's name, the address it opens, and what it may carry.

use super::{address, carry_fits, free_name};

#[test]
fn a_new_window_takes_the_first_free_name() {
    assert_eq!(free_name(|_| false), "w2");
    assert_eq!(free_name(|name| name == "w2" || name == "w3"), "w4");
}

#[test]
fn the_address_names_the_window_and_carries_the_tab() {
    assert_eq!(address("w2", ""), "index.html?window=w2");
    assert_eq!(
        address("w3", "carry=%7B%22doc%22%7D"),
        "index.html?window=w3&carry=%7B%22doc%22%7D"
    );
}

#[test]
fn a_window_carries_only_the_pages_encoded_part() {
    assert!(carry_fits(""));
    assert!(carry_fits("carry=%7B%22doc%22%3A1%7D"));
    assert!(!carry_fits("window=main"));
    assert!(!carry_fits("carry=a&window=main"));
    assert!(!carry_fits("carry=<script>"));
    assert!(!carry_fits(&format!("carry={}", "a".repeat(5000))));
}
