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

/// The hosts a release build may speak plain HTTP to, as its network config lists them.
fn cleartext_hosts(config: &str) -> Vec<String> {
    let Some(start) = config.find("<domain-config cleartextTrafficPermitted=\"true\">") else {
        return Vec::new();
    };
    let block = &config[start
        ..config[start..]
            .find("</domain-config>")
            .map_or(config.len(), |end| start + end)];
    block
        .split("<domain ")
        .skip(1)
        .filter_map(|domain| {
            let name = &domain[domain.find('>')? + 1..];
            Some(name[..name.find('<')?].trim().to_owned())
        })
        .collect()
}

/// A release build speaks plain HTTP to this phone's own loopback alone, and to every loopback
/// host the page is built to reach: the local account's issuer (`LOCAL_STACK` of the page's
/// `account-config.ts`, `http://localhost:8787` through `adb reverse`) as well as the phone's own
/// servers on 127.0.0.1. A host missing here fails the sign-in with `ERR_CLEARTEXT_NOT_PERMITTED`.
#[test]
fn a_release_build_speaks_plain_http_to_loopback_alone() -> io::Result<()> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let config = fs::read_to_string(root.join("android/src/release/res/xml/loopback_only.xml"))?;
    assert!(config.contains("<base-config cleartextTrafficPermitted=\"false\" />"));
    let hosts = cleartext_hosts(&config);
    assert_eq!(hosts, ["127.0.0.1", "localhost"]);

    let page = fs::read_to_string(root.join("../../../src/host/account-config.ts"))?;
    let local = &page[page.find("LOCAL_STACK").expect("LOCAL_STACK is declared")..];
    let issuer = local
        .split("issuer: '")
        .nth(1)
        .and_then(|rest| rest.split('\'').next());
    let host = issuer
        .and_then(|url| url.strip_prefix("http://"))
        .and_then(|rest| rest.split([':', '/']).next())
        .expect("the local issuer is a plain-http address");
    assert!(
        hosts.iter().any(|known| known == host),
        "{host} is not permitted"
    );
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
