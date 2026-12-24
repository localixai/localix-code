//! The manifest taken only whole: signed by the release key, of the app's format, an app per
//! platform, every download whole, never older than the one held.

use super::*;
use crate::testing::{SAMPLE, key, key_line, sign};

fn decoded(text: &str, held: Option<u64>) -> Result<Manifest, String> {
    let sig = sign(&key(3), text.as_bytes(), NAMESPACE);
    decode(text.as_bytes(), &sig, &key_line(&key(3)), false, held)
}

#[test]
fn a_signed_whole_manifest_is_read_with_an_app_per_platform() -> Result<(), String> {
    let manifest = decoded(SAMPLE, None)?;
    assert_eq!(manifest.app("android").and_then(|app| app.code), Some(2000));
    let mac = manifest.app("darwin-aarch64").ok_or("no Mac app")?;
    assert_eq!(mac.code, None);
    assert_eq!(
        mac.download().file(),
        "localix-code-0.2.0-darwin-aarch64.zip"
    );
    assert_eq!(manifest.app("windows-x86_64"), None, "no app is no fault");
    Ok(())
}

#[test]
fn a_platform_it_does_not_know_yet_is_kept() -> Result<(), String> {
    let text = SAMPLE.replace("\"darwin-aarch64\"", "\"linux-riscv64\"");
    let manifest = decoded(&text, None)?;
    assert!(manifest.app("linux-riscv64").is_some());
    Ok(())
}

#[test]
fn a_manifest_signed_by_another_key_or_tampered_is_refused() {
    let sig = sign(&key(4), SAMPLE.as_bytes(), NAMESPACE);
    let refused = decode(SAMPLE.as_bytes(), &sig, &key_line(&key(3)), false, None);
    assert!(refused.is_err_and(|why| why.contains("another key")));
    let sig = sign(&key(3), SAMPLE.as_bytes(), NAMESPACE);
    let tampered = SAMPLE.replace("3333333333333333", "4444444444444444");
    let refused = decode(tampered.as_bytes(), &sig, &key_line(&key(3)), false, None);
    assert_eq!(
        refused,
        Err("the manifest's signature does not match it".to_owned())
    );
}

#[test]
fn a_build_without_a_release_key_takes_nothing() {
    let sig = sign(&key(3), SAMPLE.as_bytes(), NAMESPACE);
    let refused = decode(SAMPLE.as_bytes(), &sig, "", false, None);
    assert!(refused.is_err_and(|why| why.contains("no release key")));
}

#[test]
fn an_older_manifest_than_the_one_held_is_refused() {
    assert!(decoded(SAMPLE, Some(1_733_400_000)).is_ok());
    let refused = decoded(SAMPLE, Some(1_733_400_001));
    assert!(refused.is_err_and(|why| why.contains("older")));
}

#[test]
fn a_signed_manifest_that_is_not_whole_is_still_refused() {
    for (from, to, says) in [
        (r#""format": 2"#, r#""format": 1"#, "format 1"),
        (
            "https://dl.localix.ai/localix-code/macos/",
            "http://dl.localix.ai/localix-code/macos/",
            "https",
        ),
        ("3333333333333333", "33", "SHA-256"),
        (r#""min": "0.1.0""#, r#""min": "soon""#, "soon"),
        (r#""size": 42000000"#, r#""size": 0"#, "size"),
        (r#""code": 2000,"#, "", "version code"),
    ] {
        let text = SAMPLE.replacen(from, to, 1);
        assert_ne!(text, SAMPLE, "{from} is in the sample");
        let refused = decoded(&text, None);
        assert!(
            refused.as_ref().is_err_and(|why| why.contains(says)),
            "{from} -> {to}: {refused:?}"
        );
    }
}

#[test]
fn a_manifest_with_no_app_is_refused() {
    let mut manifest: Result<Manifest, _> = serde_json::from_str(SAMPLE);
    if let Ok(manifest) = &mut manifest {
        manifest.apps.clear();
    }
    let text = manifest.ok().and_then(|m| serde_json::to_string(&m).ok());
    let refused = decoded(&text.unwrap_or_default(), None);
    assert!(refused.is_err_and(|why| why.contains("no app")));
}

#[test]
fn a_test_build_may_take_plain_http() {
    let text = SAMPLE.replace("https://", "http://");
    let sig = sign(&key(3), text.as_bytes(), NAMESPACE);
    assert!(decode(text.as_bytes(), &sig, &key_line(&key(3)), true, None).is_ok());
}

/// Apps up to 0.19 take a manifest only with the layers of a phone's server in it, so a release
/// still writes them; this one reads the apps alone, with them or without.
#[test]
fn the_layers_an_older_app_asks_for_are_passed_over() -> Result<(), String> {
    let with: serde_json::Value = serde_json::from_str(SAMPLE).map_err(|e| e.to_string())?;
    let mut without = with.clone();
    let fields = without.as_object_mut().ok_or("not an object")?;
    for layer in ["ubuntu", "node", "localixd", "system", "agents"] {
        assert!(fields.remove(layer).is_some(), "{layer} is in the sample");
    }
    assert_eq!(decoded(SAMPLE, None)?, decoded(&without.to_string(), None)?);
    Ok(())
}
