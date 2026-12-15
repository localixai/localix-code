//! What a phone takes of a signed manifest: its APK and its servers' pins; a manifest with no
//! Android app offers no APK. The format's own checks are the channel's (`localix-code-update`).

use localix_code_update::sshsig::NAMESPACE;
use localix_code_update::testing::{SAMPLE, key, key_line, sign};

use super::*;

fn decoded(text: &str) -> Result<Manifest, String> {
    let sig = sign(&key(3), text.as_bytes(), NAMESPACE);
    decode(text.as_bytes(), &sig, &key_line(&key(3)), false, None)
}

#[test]
fn a_phone_takes_its_apk_and_its_servers_pins() -> Result<(), String> {
    let manifest = decoded(SAMPLE)?;
    assert_eq!(manifest.android().and_then(|app| app.code), Some(2000));
    assert_eq!(
        manifest.apk().map(|apk| apk.file().to_owned()).as_deref(),
        Some("localix-code-0.2.0.apk")
    );
    assert_eq!(
        manifest.pins().localixd.file(),
        "localixd-0.8.0-linux-arm64.gz"
    );
    assert_eq!(manifest.pins().system, "2");
    Ok(())
}

#[test]
fn a_manifest_with_no_android_app_offers_no_apk() -> Result<(), String> {
    let text = SAMPLE.replace("\"android\"", "\"windows-x86_64\"");
    let text = text.replacen("\"code\": 2000,", "", 1);
    let manifest = decoded(&text)?;
    assert_eq!(manifest.apk(), None);
    assert_eq!(manifest.pins().node.version, "26.14.0");
    Ok(())
}
