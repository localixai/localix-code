//! Tests of a release's version, the checksum listed for a file and a file's own.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use super::*;
use crate::platform::macos::keeper::run::tests::folder;

#[test]
fn a_version_is_three_numbers_and_a_later_one_is_newer() {
    let version = |text: &str| Version::read(text);
    assert_eq!(version("0.1.5"), Some(Version(0, 1, 5)));
    assert_eq!(version("v0.1.5"), Some(Version(0, 1, 5)));
    // A build's own mark (`0.1.5+4089808-1794411590`) is of the same version.
    assert_eq!(version("0.1.5+4089808-1794411590"), Some(Version(0, 1, 5)));
    assert!(version("0.1.10") > version("0.1.9"));
    assert!(version("0.2.0") > version("0.1.99"));
    assert!(version("1.0.0") > version("0.99.99"));
    // What is not a release's version is none: a pre-release, a word, a number too many.
    for odd in [
        "0.2.0-beta.1",
        "latest",
        "1.2",
        "1.2.3.4",
        "",
        "v",
        "1.-2.3",
        "1.2.x",
    ] {
        assert_eq!(version(odd), None, "{odd}");
    }
    assert_eq!(Version(0, 2, 0).to_string(), "0.2.0");
}

#[test]
fn a_file_s_checksum_is_the_one_listed_for_its_name() {
    let sums = "\
0f3a  localixd-0.1.0-darwin-x64.gz
a3b1c5d7e9f00112233445566778899aabbccddeeff001122334455667788990  localixd-0.1.0-darwin-arm64.gz
ffff  localixd-0.1.0-linux-x64.gz
";
    assert_eq!(
        checksum(sums, "localixd-0.1.0-darwin-arm64.gz").as_deref(),
        Some("a3b1c5d7e9f00112233445566778899aabbccddeeff001122334455667788990")
    );
    // The name whole, a checksum whole: 64 hex digits, as the release writes them.
    assert_eq!(checksum(sums, "localixd-0.1.0-darwin-arm64"), None);
    assert_eq!(checksum(sums, "localixd-0.1.0-linux-x64.gz"), None);
    assert_eq!(checksum("", "localixd-0.1.0-darwin-arm64.gz"), None);
    // `sha256sum`'s mark of a binary file before the name is the same file.
    let binary = sums.replace(
        "  localixd-0.1.0-darwin-arm64",
        " *localixd-0.1.0-darwin-arm64",
    );
    assert!(checksum(&binary, "localixd-0.1.0-darwin-arm64.gz").is_some());
}

#[test]
fn a_file_s_own_checksum_is_its_sha256_in_hex() {
    let dir = folder("sha256");
    let file = dir.join("abc");
    std::fs::write(&file, "abc").unwrap();
    assert_eq!(
        sha256(&file).unwrap(),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    assert!(sha256(&dir.join("none")).is_err());
    std::fs::remove_dir_all(&dir).unwrap();
}
