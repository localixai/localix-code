//! The browser's page: the machine's words, the bird, and a policy that loads nothing.

use localixd_account::Page;

use super::{answer, html};

const SAID: Page = Page {
    status: 200,
    heading: "Signed in to Localix",
    text: "You can close this tab and go back to Localix.",
};

#[test]
fn the_page_says_the_machine_s_heading_and_line_under_the_bird() {
    let page = html(SAID);
    assert!(
        page.contains("<title>Signed in to Localix</title>"),
        "{page}"
    );
    assert!(page.contains("<h1>Signed in to Localix</h1>"), "{page}");
    assert!(page.contains("<p>You can close this tab and go back to Localix.</p>"));
    assert!(page.contains("<svg"), "the bird is drawn inline");
    assert!(
        page.contains("fill=\"currentColor\""),
        "in the text's colour"
    );
}

#[test]
fn words_are_text_never_markup() {
    let page = html(Page {
        status: 400,
        heading: "<b>&'\"",
        text: "<script>x</script>",
    });
    assert!(
        page.contains("<h1>&lt;b&gt;&amp;&#39;&quot;</h1>"),
        "{page}"
    );
    assert!(!page.contains("<script>"), "{page}");
}

#[test]
fn the_answer_is_html_that_may_load_nothing_else() {
    let response = answer(SAID);
    assert_eq!(response.status, 200);
    let header = |name: &str| {
        response
            .headers
            .iter()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.as_str())
    };
    assert_eq!(header("content-type"), Some("text/html; charset=utf-8"));
    let policy = header("content-security-policy").expect("a policy");
    assert!(policy.contains("default-src 'none'"), "{policy}");
    assert!(!response.body.contains("<script"), "the page runs nothing");
    for fetch in ["src=", "href=", "url(", "@import"] {
        assert!(
            !response.body.contains(fetch),
            "the page fetches nothing: {fetch}"
        );
    }
}
