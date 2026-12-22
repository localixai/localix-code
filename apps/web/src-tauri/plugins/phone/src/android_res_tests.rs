//! The Kotlin side's XML (manifests, resources) parses as Android's resource step reads it: a
//! comment holding a double hyphen stops the release build, where the debug build never reads
//! the release folder. The network config and the first ground are held to what the page reaches
//! and paints.

#![allow(clippy::expect_used, clippy::panic)]

use std::fs;
use std::io;
use std::path::Path;

/// Every `.xml` file under `dir`, its path and text.
fn xml_files(dir: &Path, found: &mut Vec<(String, String)>) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_dir() {
            if path.file_name().is_some_and(|name| name == "build") {
                continue;
            }
            xml_files(&path, found)?;
        } else if path.extension().is_some_and(|ext| ext == "xml") {
            found.push((path.display().to_string(), fs::read_to_string(&path)?));
        }
    }
    Ok(())
}

#[test]
fn no_xml_comment_holds_a_double_hyphen() -> io::Result<()> {
    let mut found = Vec::new();
    xml_files(
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("android/src"),
        &mut found,
    )?;
    assert!(!found.is_empty());
    for (path, text) in found {
        let mut rest = text.as_str();
        while let Some(start) = rest.find("<!--") {
            let after = &rest[start + 4..];
            let end = after.find("-->").unwrap_or(after.len());
            assert!(!after[..end].contains("--"), "{path}: a comment holds `--`");
            rest = &after[end..];
        }
    }
    Ok(())
}

/// The plain addresses the app's own page may reach, by its CSP's `connect-src` in `config`.
fn plain_sources(config: &str) -> Vec<String> {
    let Some(start) = config.find("\"connect-src\": \"") else {
        return Vec::new();
    };
    let rest = &config[start + "\"connect-src\": \"".len()..];
    rest[..rest.find('"').unwrap_or(rest.len())]
        .split_whitespace()
        .filter(|source| source.starts_with("http:") || source.starts_with("ws:"))
        .map(str::to_owned)
        .collect()
}

/// A page the person opens may be plain HTTP, and Android's setting is one for every web view of
/// the app: the app's own page is held to loopback by its CSP instead, and nothing of the native
/// side opens a connection by Java, which the setting would let through as well.
#[test]
fn plain_http_is_a_web_pages_and_never_the_apps_own() -> io::Result<()> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let network = fs::read_to_string(root.join("android/src/release/res/xml/network.xml"))?;
    assert!(network.contains("<base-config cleartextTrafficPermitted=\"true\" />"));

    let config = fs::read_to_string(root.join("../../tauri.conf.json"))?;
    assert_eq!(
        plain_sources(&config),
        [
            "http://ipc.localhost",
            "http://127.0.0.1:*",
            "ws://127.0.0.1:*"
        ]
    );
    for file in fs::read_dir(root.join("android/src/main/java"))? {
        let path = file?.path();
        let text = fs::read_to_string(&path)?;
        for opens in ["openConnection", "HttpURLConnection", "OkHttp"] {
            assert!(!text.contains(opens), "{}: {opens}", path.display());
        }
    }
    Ok(())
}

/// The app's one activity is never made anew while the app runs: the plugins hold the activity they
/// were made with, and a new one left the web pages, the haptics and the bars' colours with none. A
/// change of the wallpaper's colours, the font's size or the screen's density is taken in place.
#[test]
fn a_change_of_the_systems_look_never_makes_the_activity_anew() -> io::Result<()> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let manifest = root.join("../../gen/android/app/src/main/AndroidManifest.xml");
    let manifest = fs::read_to_string(manifest)?;
    let taken = manifest
        .split("android:configChanges=\"")
        .nth(1)
        .and_then(|rest| rest.split('"').next())
        .unwrap_or_default();
    let taken: Vec<&str> = taken.split('|').collect();
    for change in [
        "uiMode",
        "orientation",
        "screenSize",
        "density",
        "fontScale",
        "locale",
        "layoutDirection",
        "assetsPaths",
    ] {
        assert!(taken.contains(&change), "{change} makes the activity anew");
    }
    Ok(())
}

/// The colour after `name` in `text` (`#rrggbb`, `#aarrggbb`, or a Kotlin `0xAARRGGBB` when
/// `name` ends in `0x`), as `RRGGBB` upper-cased, from its first occurrence.
fn colour_after(text: &str, name: &str) -> String {
    let at = text
        .find(name)
        .unwrap_or_else(|| panic!("{name} is declared"));
    let rest = &text[at..];
    let hex = if name.ends_with("0x") {
        &rest[name.len()..]
    } else {
        &rest[rest.find('#').expect("a colour follows") + 1..]
    };
    let digits: String = hex.chars().take_while(char::is_ascii_hexdigit).collect();
    let digits = if digits.len() == 8 {
        digits[2..].to_owned()
    } else {
        digits
    };
    digits.to_ascii_uppercase()
}

/// From the splash to the page's first paint the screen is one colour: the phone's ground of the
/// token sheet (`--lx-ground` of its phone block, light and dark), which the window's theme
/// (the splash and the window behind the web view) and the plugin's ground before the page tells
/// its own both paint. A near colour of the shell's flashes between them on every start.
#[test]
fn the_window_starts_on_the_pages_phone_ground() -> io::Result<()> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let tokens =
        fs::read_to_string(root.join("../../../../../packages/ui-kit/src/styles/tokens.css"))?;
    let phone = tokens
        .rsplit("--lx-ground: light-dark(")
        .next()
        .and_then(|rest| rest.split(')').next())
        .expect("the phone's ground is declared");
    let (light, dark) = phone.split_once(',').expect("a light and a dark ground");
    let norm = |hex: &str| colour_after(hex, "#");
    let (light, dark) = (norm(light), norm(dark));

    let kotlin = fs::read_to_string(root.join("android/src/main/java/PhonePlugin.kt"))?;
    assert_eq!(
        colour_after(&kotlin, "const val GROUND = 0x"),
        dark,
        "the dark ground"
    );
    assert_eq!(
        colour_after(&kotlin, "const val LIGHT = 0x"),
        light,
        "the light ground"
    );

    let res = root.join("../../gen/android/app/src/main/res");
    for (folder, want) in [("values", &light), ("values-night", &dark)] {
        let theme = fs::read_to_string(res.join(folder).join("themes.xml"))?;
        for item in [
            "android:windowBackground",
            "android:windowSplashScreenBackground",
        ] {
            assert_eq!(&colour_after(&theme, item), want, "{folder}: {item}");
        }
    }
    Ok(())
}
