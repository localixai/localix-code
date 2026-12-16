//! The same-origin check every change of a page passes (docs/SESSION.md, "What the page asks"):
//! `Sec-Fetch-Site: same-origin`, or none and an `Origin` equal to the page's, and the header
//! `X-Localix-Code: 1`, which no cross-site form or script can add.

use axum::http::HeaderMap;

/// Whether a `POST` with `headers` comes from a page of `origin`.
pub(crate) fn same_origin(headers: &HeaderMap, origin: &str) -> bool {
    let value = |name: &str| headers.get(name).and_then(|v| v.to_str().ok());
    let site = match value("sec-fetch-site") {
        Some(site) => site == "same-origin",
        None => value("origin") == Some(origin),
    };
    site && value("x-localix-code") == Some("1")
}

#[cfg(test)]
mod tests {
    use super::same_origin;
    use axum::http::{HeaderMap, HeaderValue};

    const ORIGIN: &str = "https://code.localix.ai";

    fn headers(pairs: &[(&'static str, &'static str)]) -> HeaderMap {
        let mut h = HeaderMap::new();
        for (k, v) in pairs {
            h.insert(*k, HeaderValue::from_static(v));
        }
        h
    }

    #[test]
    fn a_page_of_the_origin_passes() {
        let fetch = headers(&[("sec-fetch-site", "same-origin"), ("x-localix-code", "1")]);
        assert!(same_origin(&fetch, ORIGIN));
        let old = headers(&[("origin", ORIGIN), ("x-localix-code", "1")]);
        assert!(same_origin(&old, ORIGIN));
    }

    #[test]
    fn a_cross_site_or_bare_request_is_refused() {
        assert!(!same_origin(
            &headers(&[("sec-fetch-site", "same-origin")]),
            ORIGIN
        ));
        let cross = headers(&[("sec-fetch-site", "cross-site"), ("x-localix-code", "1")]);
        assert!(!same_origin(&cross, ORIGIN));
        let other = headers(&[("origin", "https://evil.example"), ("x-localix-code", "1")]);
        assert!(!same_origin(&other, ORIGIN));
        let both = headers(&[
            ("sec-fetch-site", "same-site"),
            ("origin", ORIGIN),
            ("x-localix-code", "1"),
        ]);
        assert!(!same_origin(&both, ORIGIN));
    }
}
