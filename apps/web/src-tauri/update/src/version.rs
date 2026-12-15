//! Versions as the manifest, the app and the servers write them (`0.5.1`, `v26.14.0`,
//! `2.1.30-beta.1`, a system revision `3`), compared number by number: a missing number is a
//! zero, a pre-release comes before its release, and what follows a `+` is not compared. What
//! does not read as a version is never newer nor older than anything.

use std::cmp::Ordering;

/// A version, read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Version {
    numbers: Vec<u64>,
    pre: Option<String>,
}

impl Version {
    /// Reads `text`; none when it is not a version.
    pub fn parse(text: &str) -> Option<Self> {
        let text = text.trim();
        let text = text.strip_prefix('v').unwrap_or(text);
        let text = text.split('+').next().unwrap_or(text);
        let (numbers, pre) = match text.split_once('-') {
            Some((numbers, pre)) if !pre.is_empty() => (numbers, Some(pre.to_owned())),
            Some(_) => return None,
            None => (text, None),
        };
        let mut numbers: Vec<u64> = numbers
            .split('.')
            .map(|part| part.parse().ok())
            .collect::<Option<_>>()?;
        while numbers.len() > 1 && numbers.last() == Some(&0) {
            numbers.pop();
        }
        Some(Self { numbers, pre })
    }
}

impl Ord for Version {
    fn cmp(&self, other: &Self) -> Ordering {
        self.numbers
            .cmp(&other.numbers)
            .then_with(|| match (&self.pre, &other.pre) {
                (None, None) => Ordering::Equal,
                (None, Some(_)) => Ordering::Greater,
                (Some(_), None) => Ordering::Less,
                (Some(a), Some(b)) => a.cmp(b),
            })
    }
}

impl PartialOrd for Version {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

/// Whether `a` is newer than `b`; false when either is not a version.
pub fn newer(a: &str, b: &str) -> bool {
    matches!((Version::parse(a), Version::parse(b)), (Some(a), Some(b)) if a > b)
}

/// Whether what is held is below the lowest safe version `min`: an urgent update. Nothing known
/// held is below any `min`, since the server cannot be shown safe.
pub fn below(held: Option<&str>, min: Option<&str>) -> bool {
    match (held, min) {
        (_, None) => false,
        (None, Some(_)) => true,
        (Some(held), Some(min)) => newer(min, held) || Version::parse(held).is_none(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_are_compared_one_by_one_not_as_text() {
        assert!(newer("0.10.0", "0.9.9"));
        assert!(newer("v26.14.1", "26.14.0"));
        assert!(newer("2", "1"));
        assert!(!newer("0.5.1", "0.5.1"));
        assert!(!newer("0.5.0", "0.5.1"));
        assert_eq!(Version::parse("1.0"), Version::parse("1.0.0"));
    }

    #[test]
    fn a_pre_release_comes_before_its_release_and_a_build_is_not_compared() {
        assert!(newer("1.0.0", "1.0.0-beta.2"));
        assert!(newer("1.0.0-beta.2", "1.0.0-beta.1"));
        assert!(!newer("1.0.0+build.9", "1.0.0+build.1"));
    }

    #[test]
    fn what_is_not_a_version_is_never_newer() {
        assert_eq!(Version::parse("latest"), None);
        assert_eq!(Version::parse("1.x"), None);
        assert_eq!(Version::parse("1.0-"), None);
        assert!(!newer("latest", "0.1.0"));
        assert!(!newer("0.1.0", "latest"));
    }

    #[test]
    fn min_above_what_is_held_is_urgent() {
        assert!(below(Some("0.5.1"), Some("0.5.2")));
        assert!(!below(Some("0.5.2"), Some("0.5.2")));
        assert!(!below(Some("0.6.0"), Some("0.5.2")));
        assert!(!below(Some("0.5.1"), None));
        assert!(
            below(None, Some("0.5.2")),
            "an unknown version cannot be shown safe"
        );
        assert!(below(Some("garbled"), Some("0.5.2")));
    }
}
