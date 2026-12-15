//! The page a person's browser shows at the loopback port when a sign-in ends or is answered
//! wrongly: the lab's bird, the machine's heading and its one line, on the lab's dark page. It
//! is whole in itself (no script, no font, no picture fetched), and its policy lets nothing else
//! load, so a page that holds no secret also runs nothing.

use localixd_account::Page;
use localixd_transport::Response;

/// The lab's bird in one colour (`brand/logo/logo-mono.svg`, traced from the logo, never drawn).
const MARK: &str = include_str!("mark.svg");

/// What the page may load: its own style and nothing else; it may not be framed.
const POLICY: &str = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'";

/// The lab's palette (`brand/palette.md`): the page, its text, the second text.
const STYLE: &str = "\
:root{color-scheme:dark}\
*{box-sizing:border-box}\
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;\
padding:24px;background:#0b0b0b;color:#f4f4f2;text-align:center;\
font:15px/1.6 ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,\"Segoe UI\",\
Roboto,\"Helvetica Neue\",Arial,sans-serif;-webkit-font-smoothing:antialiased}\
main{max-width:440px;display:flex;flex-direction:column;align-items:center}\
.mark{color:#f4f4f2;margin-bottom:28px}\
.mark svg{display:block;width:64px;height:64px}\
h1{margin:0 0 8px;font-size:24px;line-height:1.25;font-weight:600;letter-spacing:-.01em}\
p{margin:0;color:#b0b0ad}\
.lab{margin-top:40px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8b8b87}";

/// `page` as the browser's answer.
pub(super) fn answer(page: Page) -> Response {
    Response::html(page.status, html(page)).with("content-security-policy", POLICY)
}

/// `page` drawn whole.
pub(super) fn html(page: Page) -> String {
    let heading = escaped(page.heading);
    let text = escaped(page.text);
    format!(
        "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n\
         <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n\
         <title>{heading}</title>\n<style>{STYLE}</style>\n</head>\n<body>\n<main>\n\
         <div class=\"mark\" aria-hidden=\"true\">{MARK}</div>\n<h1>{heading}</h1>\n\
         <p>{text}</p>\n<div class=\"lab\">Localix</div>\n</main>\n</body>\n</html>\n"
    )
}

/// `text` safe between tags.
fn escaped(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            c => out.push(c),
        }
    }
    out
}

#[cfg(test)]
#[path = "page/tests.rs"]
mod tests;
