//! A file the manifest names: its version, where it is published, its SHA-256 and its size. Every
//! system's app takes its own build and the phone's servers their layers as one of these, and each
//! is taken only whole ([`Download::fault`]).

use std::borrow::Cow;

use serde::{Deserialize, Serialize};

use crate::version::Version;

/// A file downloaded once and checked by its digest.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Download {
    /// The version it is.
    pub version: Cow<'static, str>,
    /// Where it is published.
    pub url: Cow<'static, str>,
    /// Its SHA-256, as the publisher's sums list it.
    pub sha256: Cow<'static, str>,
    /// Its size in bytes, for the progress before the server says it.
    pub size: u64,
}

impl Download {
    /// Its name on disk, the last part of its address; also what a step's mark records.
    pub fn file(&self) -> &str {
        self.url.rsplit('/').next().unwrap_or(&self.url)
    }

    /// Why it may not be taken, if it may not: a digest of 64 hex digits, a size, a plain file
    /// name, and an `https` address (plain `http` only where `plain_http`, a test build's own).
    pub fn fault(&self, plain_http: bool) -> Option<String> {
        let name = self.file();
        let secure =
            self.url.starts_with("https://") || plain_http && self.url.starts_with("http://");
        if !secure {
            Some(format!("{} is not served over https", self.url))
        } else if self.sha256.len() != 64 || !self.sha256.bytes().all(|b| b.is_ascii_hexdigit()) {
            Some(format!("{name} has no whole SHA-256"))
        } else if self.size == 0 {
            Some(format!("{name} has no size"))
        } else if name.is_empty() || name.starts_with('.') || name.contains(['\\', '\0']) {
            Some(format!("{} names no file", self.url))
        } else if Version::parse(&self.version).is_none() {
            Some(format!("{name} has no version"))
        } else {
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn whole() -> Download {
        Download {
            version: Cow::Borrowed("0.2.0"),
            url: Cow::Borrowed("https://dl.localix.ai/localix-code/0.2.0/app.zip"),
            sha256: Cow::Owned("a".repeat(64)),
            size: 9,
        }
    }

    #[test]
    fn a_whole_download_is_taken_and_named_by_its_address() {
        assert_eq!(whole().fault(false), None);
        assert_eq!(whole().file(), "app.zip");
    }

    #[test]
    fn a_download_that_is_not_whole_says_why() {
        let mut plain = whole();
        plain.url = Cow::Borrowed("http://dl.localix.ai/app.zip");
        assert!(plain.fault(false).is_some_and(|why| why.contains("https")));
        assert_eq!(plain.fault(true), None, "a test build may serve plain http");
        let mut short = whole();
        short.sha256 = Cow::Borrowed("abc");
        assert!(
            short
                .fault(false)
                .is_some_and(|why| why.contains("SHA-256"))
        );
        let mut hidden = whole();
        hidden.url = Cow::Borrowed("https://dl.localix.ai/.app.zip");
        assert!(hidden.fault(false).is_some());
    }
}
