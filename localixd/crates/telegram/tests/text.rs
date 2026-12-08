//! Text as Telegram takes it: Markdown printed as Telegram's HTML, and an answer cut into
//! messages. Examples for each form, then properties (V1), seeded so a failure repeats: a cut
//! never loses or reorders text and no piece passes the limit; the HTML has only our tags,
//! balanced, and no `<`, `>` or bare `&` of the input; a button's data fits in 64 bytes.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::wildcard_enum_match_arm,
    reason = "test code: a failed property is the test's failure"
)]

use localixd_telegram::split::{pieces, split_text, units};
use localixd_telegram::{DATA_MOST, Data};
use proptest::prelude::*;
use proptest::test_runner::{Config, RngSeed};

const SEED: u64 = 20_261_208;

fn html(markdown: &str) -> String {
    let all = pieces(markdown, 4096);
    assert_eq!(all.len(), 1, "{markdown:?}");
    all[0].html.clone()
}

#[test]
fn markdown_becomes_telegrams_html() {
    let cases = [
        ("**bold** and __bold__", "<b>bold</b> and <b>bold</b>"),
        ("*it* and _it_", "<i>it</i> and <i>it</i>"),
        ("snake_case_name and 2*3*4", "snake_case_name and 2*3*4"),
        ("`a < b && c`", "<code>a &lt; b &amp;&amp; c</code>"),
        (
            "[docs](https://x.dev/a?b=1&c=2)",
            "<a href=\"https://x.dev/a?b=1&amp;c=2\">docs</a>",
        ),
        ("[no](javascript:alert(1))", "[no](javascript:alert(1))"),
        ("# Title\ntext", "<b>Title</b>\ntext"),
        ("**open but not closed", "**open but not closed"),
        (
            "<script>&amp;</script>",
            "&lt;script&gt;&amp;amp;&lt;/script&gt;",
        ),
        (
            "**bold `code` inside**",
            "<b>bold <code>code</code> inside</b>",
        ),
    ];
    for (markdown, expected) in cases {
        assert_eq!(html(markdown), expected, "{markdown:?}");
    }
}

#[test]
fn fenced_code_keeps_its_language_and_its_text_as_written() {
    let text = "Look:\n```rust\nfn a() -> Vec<u8> { vec![] }\n```\ndone";
    assert_eq!(
        html(text),
        "Look:\n<pre><code class=\"language-rust\">fn a() -&gt; Vec&lt;u8&gt; { vec![] }</code></pre>done"
    );
    assert_eq!(html("```\n**not bold**\n```"), "<pre>**not bold**</pre>");
    assert_eq!(
        html("```bad! lang\nx"),
        "<pre>x</pre>",
        "an open fence runs to the end"
    );
}

#[test]
fn a_code_block_too_long_for_one_message_is_cut_at_its_lines_into_closed_blocks() {
    let code = (0..400)
        .map(|n| format!("line {n}\n"))
        .collect::<Vec<_>>()
        .concat();
    let all = pieces(&format!("```py\n{code}```"), 1000);
    assert!(all.len() > 3);
    for piece in &all {
        assert!(
            piece
                .html
                .starts_with("<pre><code class=\"language-py\">line ")
        );
        assert!(piece.html.ends_with("</code></pre>"));
        assert!(piece.plain.starts_with("```py\n") && piece.plain.ends_with("\n```"));
        assert!(units(&piece.plain) <= 1000);
    }
}

#[test]
fn the_limit_counts_as_telegram_counts_characters_outside_the_basic_plane_twice() {
    let emoji = "😀".repeat(3000);
    let all = split_text(&emoji, 4096);
    assert_eq!(all.len(), 2);
    assert_eq!(units(all[0]), 4096);
}

#[test]
fn a_button_carries_a_version_and_a_short_id() {
    let choose = Data::Choose {
        short: 0x2a,
        index: 3,
    };
    assert_eq!(choose.encode(), "v1:p:2a:3");
    assert_eq!(Data::parse("v1:p:2a:3"), Some(choose));
    assert_eq!(Data::Open { short: 7 }.encode(), "v1:o:7");
    for bad in [
        "v1:p:2a",
        "v1:o:7:1",
        "v1:p:2a:3:4",
        "v1:p:zz:1",
        "v1:p:1:999",
        "",
    ] {
        assert_eq!(Data::parse(bad), None, "{bad}");
    }
}

/// The text's characters that are not white space, fence backticks and tildes left out.
fn content(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_whitespace() && *c != '`' && *c != '~')
        .collect()
}

/// Our tags, each balanced, and nothing else that HTML would read as markup.
fn balanced(html: &str) -> Result<(), String> {
    let mut open: Vec<&str> = Vec::new();
    let mut rest = html;
    while let Some(at) = rest.find(['<', '>', '&']) {
        let (_, tail) = rest.split_at(at);
        if tail.starts_with('>') {
            return Err(format!("a raw > in {html:?}"));
        }
        if tail.starts_with('&') {
            let entity = ["&lt;", "&gt;", "&amp;"]
                .into_iter()
                .find(|e| tail.starts_with(e));
            let entity = entity.ok_or_else(|| format!("a bare & in {html:?}"))?;
            rest = tail.get(entity.len()..).unwrap();
            continue;
        }
        let end = tail
            .find('>')
            .ok_or_else(|| format!("a raw < in {html:?}"))?;
        let tag = tail.get(1..end).unwrap();
        rest = tail.get(end + 1..).unwrap();
        if let Some(name) = tag.strip_prefix('/') {
            if open.pop() != Some(name) {
                return Err(format!("</{name}> closes nothing in {html:?}"));
            }
            continue;
        }
        let name = tag.split(' ').next().unwrap_or_default();
        let known = matches!(name, "b" | "i" | "pre")
            || tag == "code"
            || (name == "code" && tag.starts_with("code class=\"language-"))
            || (name == "a" && tag.starts_with("a href=\"http") && !tag.contains('<'));
        if !known {
            return Err(format!("<{tag}> is not ours in {html:?}"));
        }
        open.push(name);
    }
    if open.is_empty() {
        Ok(())
    } else {
        Err(format!("{open:?} left open in {html:?}"))
    }
}

/// Text as agents write it, markers and fences and wide characters among plain words. A fence
/// comes only from its own atom (a lone backtick could make one by chance, whose info string,
/// not being words of the answer, a message need not keep).
fn markdownish() -> impl Strategy<Value = String> {
    let atom = prop_oneof![
        "[a-z]{1,12}",
        Just(" ".to_owned()),
        Just("\n".to_owned()),
        Just("\n\n".to_owned()),
        Just("\n```\n".to_owned()),
        Just("\n```rust\n".to_owned()),
        prop_oneof![
            Just("*"),
            Just("**"),
            Just("_"),
            Just("__"),
            Just("`ab`"),
            Just("["),
            Just("]("),
            Just(")")
        ]
        .prop_map(str::to_owned),
        prop_oneof![
            Just("<"),
            Just(">"),
            Just("&"),
            Just("\""),
            Just("#"),
            Just("😀"),
            Just("é")
        ]
        .prop_map(str::to_owned),
        Just("https://x.dev/?a=1&b".to_owned()),
    ];
    prop::collection::vec(atom, 0..400).prop_map(|atoms| atoms.concat())
}

proptest! {
    #![proptest_config(Config {
        cases: 256,
        rng_seed: RngSeed::Fixed(SEED),
        failure_persistence: None,
        ..Config::default()
    })]

    #[test]
    fn a_cut_loses_nothing_reorders_nothing_and_keeps_within_the_limit(
        text in "(?s).{0,600}", limit in 2_usize..120,
    ) {
        let all = split_text(&text, limit);
        prop_assert_eq!(all.concat(), text.clone());
        for piece in all {
            prop_assert!(!piece.is_empty());
            prop_assert!(units(piece) <= limit);
        }
    }

    #[test]
    fn messages_keep_the_answers_words_in_order_each_within_the_limit(
        markdown in markdownish(), limit in 64_usize..600,
    ) {
        let all = pieces(&markdown, limit);
        let plain: String = all.iter().map(|p| p.plain.as_str()).collect();
        let without_langs = |text: &str| content(&text.replace("```rust", "```"));
        prop_assert_eq!(without_langs(&plain), without_langs(&markdown));
        for piece in &all {
            prop_assert!(!piece.plain.trim().is_empty());
            prop_assert!(units(&piece.plain) <= limit, "{} > {}", units(&piece.plain), limit);
        }
    }

    #[test]
    fn the_html_has_only_our_tags_balanced_and_none_of_the_inputs_markup(markdown in markdownish()) {
        for piece in pieces(&markdown, 4096) {
            if let Err(why) = balanced(&piece.html) {
                return Err(TestCaseError::fail(why));
            }
        }
    }

    #[test]
    fn a_buttons_data_fits_in_64_bytes_and_reads_back(short: u32, index: u8) {
        for data in [Data::Choose { short, index }, Data::Open { short }] {
            let text = data.encode();
            prop_assert!(text.len() <= DATA_MOST);
            prop_assert_eq!(Data::parse(&text), Some(data));
        }
    }
}
