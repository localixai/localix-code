//! The plugin's build step: its commands' permissions, its Kotlin library, and what a server is made
//! of named to the Rust side (`pins.rs` in `OUT_DIR`, from `apps/web/phone-system/pins.json`).
//!
//! A build carries the system and localixd when both are in the plugin's assets
//! (`apps/web/scripts/android-system.sh --carry`), and downloads them on the phone when neither is.
//! Google Play forbids an app to download programs, so its build (`LOCALIX_CODE_CHANNEL=play`) stops
//! here without them. One that downloads must name whole, published files: a release build stops
//! here at a pin that is not whole; any other says so and goes on.
//!
//! A trial build takes either file from another address: `LOCALIX_SYSTEM_URL`, `LOCALIX_SYSTEM_SHA256`
//! and `LOCALIX_SYSTEM_SIZE`, or the same of `LOCALIX_LOCALIXD_`, all three of a file together. Only
//! these may be plain http.

use std::borrow::Cow;
use std::env;
use std::fs;
use std::path::Path;

use localix_code_update::Download;
use serde_json::Value;

/// The page's commands (`src/commands.rs`), each with its generated permission.
const COMMANDS: &[&str] = &[
    "list", "create", "start", "stop", "repair", "rename", "size", "remove", "remote", "endpoint",
];

/// What a build may carry, in the plugin's Android assets.
const PACKED: [&str; 2] = ["system.tar.zst", "localixd.zst"];

fn main() -> Result<(), String> {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
    let here = Path::new(env!("CARGO_MANIFEST_DIR"));
    let file = here.join("../../../phone-system/pins.json");
    println!("cargo:rerun-if-changed={}", file.display());
    let shown = file.display();
    let text = fs::read_to_string(&file).map_err(|why| format!("{shown}: {why}"))?;
    let pins: Value = serde_json::from_str(&text).map_err(|why| format!("{shown}: {why}"))?;

    let phone = env::var("CARGO_CFG_TARGET_OS").is_ok_and(|os| os == "android");
    let carried = phone && carried(&here.join("android/src/main"))?;
    let system = source(&pins, "/system", "/revision", "LOCALIX_SYSTEM")?;
    let localixd = source(&pins, "/localixd", "/localixd/version", "LOCALIX_LOCALIXD")?;
    if phone && !carried {
        whole(&system)?;
        whole(&localixd)?;
    }
    write(&pins, carried, &system.download, &localixd.download)
}

/// Whether the plugin's sources in `main` hold what a build may carry: both files or neither, and both
/// for the store's build.
fn carried(main: &Path) -> Result<bool, String> {
    // The folder of the assets: they come and go in it, and a path that is not there is always new.
    println!("cargo:rerun-if-changed={}", main.display());
    println!("cargo:rerun-if-env-changed=LOCALIX_CODE_CHANNEL");
    let assets = main.join("assets");
    let there = PACKED.map(|name| assets.join(name).exists());
    let store = env::var("LOCALIX_CODE_CHANNEL").is_ok_and(|channel| channel == "play");
    match there {
        [true, true] => Ok(true),
        [false, false] if !store => Ok(false),
        _ => Err(format!(
            "{} does not hold {}: run apps/web/scripts/android-system.sh with --carry{}",
            assets.display(),
            PACKED.join(" and "),
            if store {
                " (a build for Google Play downloads no program)"
            } else {
                ", or with --lean for a build that downloads them"
            }
        )),
    }
}

/// Where a file is downloaded from, and whether that is a trial's own address.
struct Source {
    download: Download,
    trial: bool,
}

/// The text at `at` in the pins.
fn said<'a>(pins: &'a Value, at: &str) -> Result<&'a str, String> {
    let found = pins.pointer(at).and_then(Value::as_str);
    found.ok_or_else(|| format!("pins.json: no {at}"))
}

/// The download pinned at `at`, of the version at `version`, or the one the environment names for a
/// trial with the names that begin with `name`.
fn source(pins: &Value, at: &str, version: &str, name: &str) -> Result<Source, String> {
    let told = ["URL", "SHA256", "SIZE"].map(|part| {
        println!("cargo:rerun-if-env-changed={name}_{part}");
        env::var(format!("{name}_{part}")).ok()
    });
    let (url, sha256, size, trial) = match told {
        [Some(url), Some(sha256), Some(size)] => {
            let size = size.trim().parse();
            let size = size.map_err(|why| format!("{name}_SIZE: {why}"))?;
            (url, sha256, size, true)
        }
        [None, None, None] => {
            let size = pins.pointer(&format!("{at}/size")).and_then(Value::as_u64);
            (
                said(pins, &format!("{at}/url"))?.to_owned(),
                said(pins, &format!("{at}/sha256"))?.to_owned(),
                size.ok_or_else(|| format!("pins.json: no {at}/size"))?,
                false,
            )
        }
        _ => return Err(format!("{name}_URL, _SHA256 and _SIZE go together")),
    };
    Ok(Source {
        download: Download {
            version: Cow::Owned(said(pins, version)?.to_owned()),
            url: Cow::Owned(url),
            sha256: Cow::Owned(sha256),
            size,
        },
        trial,
    })
}

/// That a build which downloads `source` names a whole file: an error in a release or a trial, a
/// warning in any other, so the code is checked and tried before its pins are set.
fn whole(source: &Source) -> Result<(), String> {
    let Some(why) = source.download.fault(source.trial) else {
        return Ok(());
    };
    let why = format!("{why} (apps/web/phone-system/pins.json)");
    if source.trial || env::var("PROFILE").is_ok_and(|profile| profile == "release") {
        return Err(format!("this build could download no server: {why}"));
    }
    println!("cargo:warning=this build can download no server: {why}");
    Ok(())
}

/// Writes the versions, the two downloads and whether they are carried as constants.
fn write(
    pins: &Value,
    carried: bool,
    system: &Download,
    localixd: &Download,
) -> Result<(), String> {
    let mut out = format!(
        "/// Whether this build carries both files, and downloads neither.\n\
         pub const CARRIED: bool = {carried};\n"
    );
    for (name, about, at) in [
        ("UBUNTU", "Ubuntu's version.", "/ubuntu/version"),
        ("NODE", "Node.js's version.", "/node/version"),
        ("LOCALIXD", "localixd's version.", "/localixd/version"),
        (
            "REVISION",
            "The revision of the system made of them.",
            "/revision",
        ),
    ] {
        out.push_str(&format!(
            "/// {about}\npub const {name}: &str = {:?};\n",
            said(pins, at)?
        ));
    }
    for (name, about, from) in [
        ("SYSTEM_FILE", "The system's archive.", system),
        ("LOCALIXD_FILE", "localixd, packed.", localixd),
    ] {
        out.push_str(&format!(
            "/// {about}\npub static {name}: Download = Download {{\n    \
             version: Cow::Borrowed({:?}),\n    url: Cow::Borrowed({:?}),\n    \
             sha256: Cow::Borrowed({:?}),\n    size: {},\n}};\n",
            from.version, from.url, from.sha256, from.size
        ));
    }
    let dir = env::var("OUT_DIR").map_err(|why| format!("OUT_DIR: {why}"))?;
    fs::write(Path::new(&dir).join("pins.rs"), out).map_err(|why| format!("pins.rs: {why}"))
}
