//! Unit tests of the dispatch's routing isolation: `/auth` matches only exact or segment-bounded
//! subpaths, never prefixes like `/auth2`, keeping CORS strictly confined to `/relay`.

use super::is_auth_path;

#[test]
fn auth_path_matches_only_exact_or_child_segments() {
    assert!(is_auth_path("/auth", "/auth"));
    assert!(is_auth_path("/auth/session", "/auth"));
    assert!(is_auth_path("/auth/ticket", "/auth"));
    assert!(!is_auth_path("/auth2", "/auth"));
    assert!(!is_auth_path("/auth2/session", "/auth"));
    assert!(!is_auth_path("/relay/v1/machines", "/auth"));
    assert!(!is_auth_path("/", "/auth"));
}
