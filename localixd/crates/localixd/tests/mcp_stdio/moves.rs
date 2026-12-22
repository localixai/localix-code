//! Who may read and run a file that `apply_patch` moves, by the files' own modes, against a running
//! daemon.

use std::collections::BTreeMap;
use std::fs::{Permissions, read_to_string, set_permissions};
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};

use localixd_conformance::Home;
use localixd_conformance::serve::Serve;
use serde_json::json;

use crate::harness::McpProc;

/// Each file under a folder, by its path in it: its text and its mode, in octal.
pub(crate) type Found = BTreeMap<String, (String, String)>;

pub(crate) fn found(root: &Path) -> Found {
    let mut files = Found::new();
    let mut folders = vec![root.to_owned()];
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(&folder).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                folders.push(path);
                continue;
            }
            let mode = path.metadata().unwrap().permissions().mode() & 0o777;
            let name = path.strip_prefix(root).unwrap().display().to_string();
            files.insert(name, (read_to_string(&path).unwrap(), format!("{mode:o}")));
        }
    }
    files
}

/// A folder that holds these files, each with its text and mode.
pub(crate) fn folder(files: &[(&str, &str, u32)]) -> (tempfile::TempDir, PathBuf) {
    let work = tempfile::tempdir().unwrap();
    let root = work.path().canonicalize().unwrap();
    for (name, text, mode) in files {
        let path = root.join(name);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, text).unwrap();
        set_permissions(&path, Permissions::from_mode(*mode)).unwrap();
    }
    (work, root)
}

pub(crate) fn in_folder(home: &Path, root: &Path) -> McpProc {
    McpProc::spawn(home, &["--cwd", &root.display().to_string()])
}

pub(crate) fn apply(mcp: &mut McpProc, patch: &str) -> (String, bool) {
    let patch = format!("*** Begin Patch\n{patch}*** End Patch\n");
    mcp.call_tool("apply_patch", &json!({ "patch": patch }))
}

pub(crate) const SWAP: &str = "*** Update File: .env\n*** Move to: tmp\n*** Update File: example\n*** Move \
                    to: .env\n*** Update File: tmp\n*** Move to: example\n";

#[test]
fn a_moved_file_keeps_its_access_whatever_place_it_takes() {
    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let mut wrong = Vec::new();
    for (patch, after) in [
        // To a free name, for a group too.
        (
            "*** Update File: example\n*** Move to: bin/example\n",
            [
                (".env", "secret\n", "600"),
                ("bin/example", "open\n", "664"),
                ("run.sh", "run\n", "755"),
            ]
            .as_slice(),
        ),
        // In a chain.
        (
            "*** Update File: example\n*** Move to: moved\n*** Update File: .env\n*** Move to: \
             example\n@@\n-secret\n+new secret\n",
            &[
                ("example", "new secret\n", "600"),
                ("moved", "open\n", "664"),
                ("run.sh", "run\n", "755"),
            ],
        ),
        // Onto a deleted file.
        (
            "*** Delete File: example\n*** Update File: run.sh\n*** Move to: example\n",
            &[(".env", "secret\n", "600"), ("example", "run\n", "755")],
        ),
        // Into a folder of its own name.
        (
            "*** Update File: run.sh\n*** Move to: run.sh/deep/run.sh\n*** Update File: .env\n\
             *** Move to: .env/base\n",
            &[
                (".env/base", "secret\n", "600"),
                ("example", "open\n", "664"),
                ("run.sh/deep/run.sh", "run\n", "755"),
            ],
        ),
        // Two that swap names.
        (
            SWAP,
            &[
                (".env", "open\n", "664"),
                ("example", "secret\n", "600"),
                ("run.sh", "run\n", "755"),
            ],
        ),
    ] {
        let (_work, root) = folder(&[
            (".env", "secret\n", 0o600),
            ("example", "open\n", 0o664),
            ("run.sh", "run\n", 0o755),
        ]);
        let (said, failed) = apply(&mut in_folder(home.path(), &root), patch);
        let after: Found = after
            .iter()
            .map(|(name, text, mode)| {
                ((*name).to_owned(), ((*text).to_owned(), (*mode).to_owned()))
            })
            .collect();
        let found = found(&root);
        if failed || found != after {
            wrong.push(format!("{patch}left {found:?}\n{said}"));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn a_move_between_folders_no_one_folder_of_the_device_holds_says_what_it_could_not_keep() {
    let home = Home::new();
    let (_work, root) = folder(&[("x/.env", "secret\n", 0o600), ("y/a.txt", "open\n", 0o644)]);
    std::fs::write(
        home.path().join("access.toml"),
        format!(
            "[devices.local]\nname = \"local\"\nprofile = \"full\"\nfolders = [{:?}, {:?}]\n",
            root.join("x"),
            root.join("y")
        ),
    )
    .unwrap();
    set_permissions(
        home.path().join("access.toml"),
        Permissions::from_mode(0o600),
    )
    .unwrap();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let mut mcp = in_folder(home.path(), &root.join("x"));
    let to = "*** Update File: .env\n*** Move to: ../y/.env\n";
    let (said, failed) = apply(&mut mcp, to);
    assert!(!failed, "{said}");
    assert_eq!(read_to_string(root.join("y/.env")).unwrap(), "secret\n");
    assert!(!root.join("x/.env").exists());
    assert!(
        said.contains("could not be given the access `.env` had"),
        "{said}"
    );
}
