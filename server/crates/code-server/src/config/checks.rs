//! The value checks of the unified configuration: a URL the relay can address, the issuer's URL
//! (a path of any case, as an issuer's realm may have), a path of segments, and distinct lists.

use relay_domain::Address;
use std::collections::BTreeSet;

/// Whether no item of `items` comes twice.
pub(crate) fn distinct<'a>(items: impl Iterator<Item = &'a str>) -> bool {
    let mut seen = BTreeSet::new();
    items.into_iter().all(|item| seen.insert(item))
}

/// Whether `raw` is `/segment[/segment]`: no empty, `.` or `..` segment, no trailing slash.
pub(crate) fn is_path(raw: &str) -> bool {
    raw.strip_prefix('/').is_some_and(segments_ok)
}

fn segments_ok(rest: &str) -> bool {
    rest.split('/').all(|seg| {
        !matches!(seg, "" | "." | "..")
            && seg
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_.~".contains(&b))
    })
}

/// Whether `raw` is an address the relay takes, with no path unless `allow_path`.
pub(crate) fn valid_url(raw: &str, allow_path: bool) -> bool {
    Address::parse(raw).is_some_and(|addr| allow_path || addr.path().is_empty())
}

/// Whether `raw` is the issuer's URL: `https://host[:port][/path]`, or `http://` on a loopback
/// host, with no query, fragment, userinfo or trailing slash; the path keeps its case.
pub(crate) fn valid_issuer(raw: &str) -> bool {
    if Address::parse(raw).is_some() {
        return true;
    }
    let Some(rest) = raw.strip_prefix("https://") else {
        return false;
    };
    if rest.contains(['?', '#', '@', '\\', ' ']) {
        return false;
    }
    let (authority, path) = rest.find('/').map_or((rest, ""), |at| rest.split_at(at));
    let host_ok = Address::parse(&format!("https://{authority}")).is_some();
    host_ok && (path.is_empty() || is_path(path))
}
