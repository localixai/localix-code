//! P5: `unsafe` lives in one module of the workspace, the terminal library's adapter.

use super::{LAYERS, crates_dir, manifest, sources};

/// The adapter of the terminal library: the only place `unsafe` may be written (P5).
const UNSAFE_HOME: &str = "vt/src/ghostty";

/// How `unsafe` is written in code: a block, a function, an impl, a trait or a foreign block.
/// The word in a string or a comment is not code.
const UNSAFE_CODE: [&str; 5] = [
    "unsafe {",
    "unsafe fn",
    "unsafe impl",
    "unsafe trait",
    "unsafe extern",
];

/// P5: every crate takes the workspace's lints, which forbid `unsafe`, but `vt`; `vt`'s table is
/// the workspace's with `unsafe_code` denied instead, so the one module allowed it is the only
/// one; and no other file says `unsafe`.
#[test]
fn p5_unsafe_only_in_the_terminal_adapter() {
    let root: toml::Table = std::fs::read_to_string(crates_dir().join("../Cargo.toml"))
        .unwrap()
        .parse()
        .unwrap();
    let workspace = root["workspace"]["lints"].as_table().unwrap().clone();
    for (dir, _) in LAYERS {
        let lints = manifest(dir)["lints"].as_table().unwrap().clone();
        if *dir == "vt" {
            let mut expected = workspace.clone();
            expected["rust"]["unsafe_code"] = toml::Value::String("deny".to_owned());
            assert_eq!(
                lints, expected,
                "vt's lints: the workspace's, unsafe_code denied (P5)"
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
            let home = crates_dir().join(UNSAFE_HOME);
            if path.starts_with(&home) || path == home.with_extension("rs") {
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
                "{}: says unsafe outside {UNSAFE_HOME} (P5)",
                path.display()
            );
        }
    }
}
