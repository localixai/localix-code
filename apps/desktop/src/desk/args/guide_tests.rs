//! Tests that the guide is the one text of how an agent uses the window: each topic prints on
//! its own, every call it shows is one the tool takes, and the tool's description is built from
//! it.

use serde_json::Value;

use super::{description, guide};

/// The topics this build has, the overview first.
const TOPICS: [&str; 8] = [
    "window",
    "commands",
    "pages",
    "terminals",
    "panes",
    "board",
    "files",
    "person",
];

/// Every topic's text, as the `guide` action prints it.
fn whole() -> String {
    TOPICS
        .iter()
        .map(|topic| guide(Some(topic), &[]).unwrap())
        .collect::<Vec<_>>()
        .join("\n")
}

/// The calls a text shows: each line of a `json` block, an object of the tool's arguments.
fn calls(text: &str) -> Vec<Value> {
    let blocks = text.split("```json\n").skip(1);
    (blocks.flat_map(|block| block.split("```").next().unwrap_or_default().lines()))
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(|line| serde_json::from_str(line).unwrap_or_else(|why| panic!("{line}: {why}")))
        .collect()
}

/// A call checked as the tool checks it, and each of its steps given as words as the desk reads
/// them; how many short steps it held.
fn checked(call: &Value) -> usize {
    assert_eq!(super::super::check(call), Ok(()), "{call}");
    let steps = call["steps"].as_array().cloned().unwrap_or_default();
    let words: Vec<&str> = steps.iter().filter_map(Value::as_str).collect();
    for step in &words {
        let step = crate::short::line(step).unwrap_or_else(|why| panic!("{step}: {why}"));
        assert_eq!(super::super::check(&step), Ok(()), "{call}: {step}");
    }
    words.len()
}

#[test]
fn every_topic_prints_alone_within_what_a_host_keeps() {
    assert_eq!(guide(None, &[]), guide(Some("window"), &[]));
    for topic in TOPICS {
        let text = guide(Some(topic), &[]).unwrap();
        // Some hosts keep only the first 4096 bytes of what a call prints or a tool says.
        assert!(text.len() <= 4096, "{topic}: {} bytes", text.len());
        assert!(
            !text.contains("llxcode window"),
            "{topic} names a command there is none of"
        );
    }
    // The overview names each other topic, so one printout leads to all.
    let overview = guide(None, &[]).unwrap();
    for topic in &TOPICS[1..] {
        assert!(overview.contains(&format!("- {topic}: ")), "{overview}");
    }
    let why = guide(Some("more"), &[]).unwrap_err();
    assert!(
        why.starts_with("no topic `more`") && why.contains("pages"),
        "{why}"
    );
}

#[test]
fn every_call_the_guide_shows_is_one_the_tool_takes() {
    let shown = calls(&whole());
    assert!(shown.len() >= 20, "{} calls", shown.len());
    let short: usize = shown.iter().map(checked).sum();
    assert!(short >= 12, "{short} short steps");
}

#[test]
fn the_description_is_the_overviews_lead_and_a_line_a_topic() {
    let said = description();
    let overview = guide(None, &[]).unwrap();
    let lead = overview.split("```").next().unwrap_or_default().trim_end();
    assert!(said.starts_with(lead), "{said}");
    for topic in &TOPICS[1..] {
        let first = guide(Some(topic), &[]).unwrap();
        let line = format!("- {topic}: {}", first.lines().next().unwrap_or_default());
        assert!(said.contains(&line), "{said}\nhas no {line}");
    }
    assert!(
        said.contains("the `guide` action with its `topic`"),
        "{said}"
    );
    // It is the short form: the rest is a topic away.
    assert!(said.len() <= 2560, "{} bytes", said.len());
}
