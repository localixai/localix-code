//! What a phone takes of a signed manifest: its APK; a manifest with no Android app offers none, and
//! neither does any to an app a store updates. The format's own checks are the channel's (`localix-code-update`).

use localix_code_update::sshsig::NAMESPACE;
use localix_code_update::testing::{SAMPLE, key, key_line, sign};

use super::*;

fn decoded(text: &str) -> Result<Manifest, String> {
    let sig = sign(&key(3), text.as_bytes(), NAMESPACE);
    decode(text.as_bytes(), &sig, &key_line(&key(3)), false, None)
}

#[test]
fn a_phone_takes_its_apk() -> Result<(), String> {
    let manifest = decoded(SAMPLE)?;
    assert_eq!(manifest.android().and_then(|app| app.code), Some(2000));
    assert_eq!(
        manifest.apk().map(|apk| apk.file().to_owned()).as_deref(),
        Some("localix-code-0.2.0.apk")
    );
    Ok(())
}

#[test]
fn a_manifest_with_no_android_app_offers_no_apk() -> Result<(), String> {
    let text = SAMPLE.replace("\"android\"", "\"windows-x86_64\"");
    let text = text.replacen("\"code\": 2000,", "", 1);
    let manifest = decoded(&text)?;
    assert_eq!(manifest.apk(), None);
    Ok(())
}

#[test]
fn an_app_of_a_store_is_offered_no_apk() -> Result<(), String> {
    let manifest = decoded(SAMPLE)?;
    let app = manifest.app(ANDROID);
    assert!(offered_here(app, false).is_some());
    assert_eq!(offered_here(app, true), None);
    Ok(())
}
