//! What a change of the Event Center's list does outside the window: new things posted only while
//! the person is in another app, and what no longer waits taken back.

use std::collections::HashMap;

use super::{Listed, Notice, all, gone, news, owner};

fn notice(key: &str) -> Notice {
    Notice {
        key: key.to_string(),
        title: format!("{key} title"),
        body: "Programs Say · Needs you".to_string(),
        category: None,
        group: None,
        answers: vec![],
        picks: vec![],
        ask: None,
        quiet: false,
    }
}

fn keys(keys: &[&str]) -> Listed {
    keys.iter()
        .map(|key| (key.to_string(), notice(key).said()))
        .collect()
}

#[test]
fn a_question_known_by_its_words_only_later_is_posted_anew() {
    let mut asked = notice("chat:a:ask");
    asked.body = "Run this command? bun test".to_string();
    asked.ask = Some("t1".to_string());
    let now = [asked];
    assert_eq!(news(&keys(&["chat:a:ask"]), &now, true), vec![&now[0]]);
}

#[test]
fn what_the_small_window_shows_is_not_posted_until_it_turns_out_not_to() {
    let aloud = [notice("chat:a:ask")];
    let mut quiet = aloud.clone();
    quiet[0].quiet = true;
    assert!(news(&keys(&[]), &quiet, true).is_empty());
    let told = Listed::from([("chat:a:ask".to_string(), quiet[0].said())]);
    assert_eq!(news(&told, &aloud, true), vec![&aloud[0]]);
    assert!(gone(&told, &told).is_empty());
}

#[test]
fn a_new_thing_is_posted_only_while_the_person_is_in_another_app() {
    let now = [notice("chat:a:ask")];
    assert_eq!(news(&keys(&[]), &now, true), vec![&now[0]]);
    assert!(news(&keys(&[]), &now, false).is_empty());
}

#[test]
fn what_was_already_told_is_not_posted_again() {
    let now = [notice("chat:a:ask"), notice("terminal:t1:said")];
    assert_eq!(news(&keys(&["chat:a:ask"]), &now, true), vec![&now[1]]);
}

#[test]
fn what_no_window_lists_any_more_is_taken_back() {
    let before = keys(&["chat:b:ask", "chat:a:ask", "terminal:t1:said"]);
    let after = keys(&["terminal:t1:said", "chat:c:ask"]);
    assert_eq!(gone(&before, &after), ["chat:a:ask", "chat:b:ask"]);
    assert!(gone(&after, &after).is_empty());
}

fn held(windows: &[(&str, &[&str])]) -> HashMap<String, Listed> {
    windows
        .iter()
        .map(|(label, listed)| ((*label).to_string(), keys(listed)))
        .collect()
}

#[test]
fn a_press_goes_to_the_front_window_when_it_lists_the_notice_else_to_one_that_does() {
    let windows = held(&[("main", &["a", "b"]), ("w2", &["b", "c"])]);
    assert_eq!(owner(&windows, "b", Some("w2")).as_deref(), Some("w2"));
    assert_eq!(owner(&windows, "a", Some("w2")).as_deref(), Some("main"));
    assert_eq!(owner(&windows, "c", None).as_deref(), Some("w2"));
    assert_eq!(owner(&windows, "z", Some("main")), None);
}

#[test]
fn what_any_window_lists_is_counted_once() {
    let windows = held(&[("main", &["a", "b"]), ("w2", &["b", "c"])]);
    assert_eq!(all(&windows), keys(&["a", "b", "c"]));
}

#[test]
fn notices_deserialize_with_optional_category_and_group() -> Result<(), serde_json::Error> {
    let minimal: Notice =
        serde_json::from_str(r#"{"key":"chat:s1:ask","title":"Cart","body":"Needs you"}"#)?;
    assert_eq!(minimal.category, None);
    assert_eq!(minimal.group, None);

    let grouped: Notice = serde_json::from_str(
        r#"{"key":"chat:s1:reply","title":"Cart","body":"Finished replying · shop","category":"reply","group":"chat:s1"}"#,
    )?;
    assert_eq!(grouped.category.as_deref(), Some("reply"));
    assert_eq!(grouped.group.as_deref(), Some("chat:s1"));
    Ok(())
}
