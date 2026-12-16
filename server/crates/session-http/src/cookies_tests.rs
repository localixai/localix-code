//! Unit tests of the cookies: the attributes the contract names, and only our cookie read.

use super::{Cookie, SESSION, read};
use axum::http::{HeaderMap, HeaderValue, header};
use session_domain::Seconds;

#[test]
fn a_cookie_carries_the_host_prefix_attributes() {
    let set = Cookie::session(String::from("abc"), Seconds::new(60)).header();
    assert_eq!(
        set,
        "__Host-localix_code=abc; Path=/; Max-Age=60; Secure; HttpOnly; SameSite=Lax"
    );
    assert!(
        Cookie::clear_flow()
            .header()
            .starts_with("__Host-localix_code_flow=; Path=/; Max-Age=0;")
    );
}

#[test]
fn only_the_named_cookie_is_read() {
    let mut h = HeaderMap::new();
    h.append(
        header::COOKIE,
        HeaderValue::from_static("other=1; __Host-localix_code_flow=f"),
    );
    h.append(
        header::COOKIE,
        HeaderValue::from_static("__Host-localix_code=s"),
    );
    assert_eq!(read(&h, SESSION).as_deref(), Some("s"));
    assert_eq!(read(&HeaderMap::new(), SESSION), None);
}
