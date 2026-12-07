//! P5: `unsafe` lives in two modules of the workspace, each the one wall before a foreign
//! library's raw bindings: the terminal library's adapter and the Windows side of the system.

use super::{LAYERS, crates_dir, manifest, sources};

/// Where `unsafe` may be written (P5): each crate's one module, under `crates/`.
const UNSAFE_HOMES: [(&str, &str); 2] = [("vt", "vt/src/ghostty"), ("os", "os/src/windows")];

/// How `unsafe` is written in code: a block, a function, an impl, a trait or a foreign block.
/// The word in a string or a comment is not code.
const UNSAFE_CODE: [&str; 5] = [
    "unsafe {",
    "unsafe fn",
    "unsafe impl",
    "unsafe trait",
    "unsafe extern",
];

/// P5: every crate takes the workspace's lints, which forbid `unsafe`, but those of
/// [`UNSAFE_HOMES`]; their table is the workspace's with `unsafe_code` denied instead, so the one
/// module each allows it in is the only one; and no other file says `unsafe`.
#[test]
fn p5_unsafe_only_in_the_terminal_adapter_and_the_windows_system() {
    let root: toml::Table = std::fs::read_to_string(crates_dir().join("../Cargo.toml"))
        .unwrap()
        .parse()
        .unwrap();
    let workspace = root["workspace"]["lints"].as_table().unwrap().clone();
    for (dir, _) in LAYERS {
        let lints = manifest(dir)["lints"].as_table().unwrap().clone();
        let home = UNSAFE_HOMES
            .iter()
            .find(|(crate_dir, _)| crate_dir == dir)
            .map(|(_, home)| crates_dir().join(home));
        if home.is_some() {
            let mut expected = workspace.clone();
            expected["rust"]["unsafe_code"] = toml::Value::String("deny".to_owned());
            assert_eq!(
                lints, expected,
                "{dir}'s lints: the workspace's, unsafe_code denied (P5)"
            );
        } else {
            assert_eq!(
                lints.get("workspace"),
                Some(&toml::Value::Boolean(true)),
                "{dir}: lints"
            );
        }
        let mut files = Vec::new();
        sources(&crates_dir().join(dir).join("src"), &mut files);
        for path in files {
            let inside = home
                .as_ref()
                .is_some_and(|home| path.starts_with(home) || path == home.with_extension("rs"));
            if inside {
                continue;
            }
            let text = std::fs::read_to_string(&path).unwrap();
            let code = text
                .lines()
                .map(|line| line.split("//").next().unwrap_or_default());
            let written = code
                .into_iter()
                .any(|line| UNSAFE_CODE.iter().any(|form| line.contains(form)));
            assert!(
                !written,
                "{}: says unsafe outside {UNSAFE_HOMES:?} (P5)",
                path.display()
            );
        }
    }
}
