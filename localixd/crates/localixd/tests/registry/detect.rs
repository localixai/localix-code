//! Detection at the start over this machine's real files (the Bun daemon's `detected.test.ts`):
//! from the registry's cache only, with no network; an npm global install found through its
//! link (on Windows its batch shim), with the icon the cache holds; nothing found without a
//! cache, and never a build the daemon unpacked into its own home.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use localixd::registry::{detected_at_start, write_cache};
use localixd_registry::cache::{CachedIcon, RegistryCache};
use localixd_registry::parse_entry;
use serde_json::{Value, json};

const ICON: &str = "<svg xmlns=\"http://www.w3.org/2000/svg\"><path d=\"M0 0h16v16z\"/></svg>";

fn npx_entry() -> Value {
    json!({
        "id": "example-agent", "name": "Example Agent", "version": "1.2.3", "description": "An agent for the tests",
        "icon": "https://r.example/icon.svg",
        "distribution": { "npx": { "package": "@example/agent@1.2.3", "args": ["--acp"] } },
    })
}

/// npm's global install of the entry's package as this system has it, real files; the folder on
/// PATH and the command there: on Unix a link from `bin` into `lib/node_modules`; on Windows the
/// batch shim npm writes beside its `node_modules`.
fn install_globally(root: &Path) -> (PathBuf, PathBuf) {
    let modules = if cfg!(windows) {
        "node_modules"
    } else {
        "lib/node_modules"
    };
    let package = root.join(modules).join("@example/agent");
    std::fs::create_dir_all(package.join("bin")).unwrap();
    std::fs::write(package.join("bin/run.js"), "#!/usr/bin/env node\n").unwrap();
    std::fs::write(
        package.join("package.json"),
        json!({ "name": "@example/agent", "bin": { "example": "bin/run.js" } }).to_string(),
    )
    .unwrap();
    #[cfg(unix)]
    {
        std::fs::create_dir(root.join("bin")).unwrap();
        std::os::unix::fs::symlink(
            "../lib/node_modules/@example/agent/bin/run.js",
            root.join("bin/example"),
        )
        .unwrap();
        (root.join("bin"), root.join("bin/example"))
    }
    #[cfg(windows)]
    {
        let shim = "@ECHO off\r\nSETLOCAL\r\nSET dp0=%~dp0\r\nIF EXIST \"%dp0%\\node.exe\" (\r\n  \
                    SET \"_prog=%dp0%\\node.exe\"\r\n) ELSE (\r\n  SET \"_prog=node\"\r\n)\r\n\
                    endLocal & \"%_prog%\"  \"%dp0%\\node_modules\\@example\\agent\\bin\\run.js\" %*\r\n";
        std::fs::write(root.join("example.cmd"), shim).unwrap();
        (root.to_owned(), root.join("example.cmd"))
    }
}

fn cache(entries: &[Value], icons: BTreeMap<String, CachedIcon>) -> RegistryCache {
    RegistryCache {
        url: "https://r.example/registry.json".to_owned(),
        fetched_at: "2026-11-28T00:00:00.000Z".to_owned(),
        entries: entries
            .iter()
            .map(|entry| parse_entry(entry).unwrap())
            .collect(),
        icons,
    }
}

fn env(path: &Path) -> BTreeMap<String, String> {
    [("PATH".to_owned(), path.display().to_string())].into()
}

#[tokio::test(flavor = "multi_thread")]
async fn with_no_cache_nothing_is_found_with_one_the_install_is_found_with_its_icon() {
    let folder = tempfile::tempdir().unwrap();
    let root = <localixd_os::Native as localixd_os::Places>::real(folder.path()).unwrap();
    let home = root.join("home");
    std::fs::create_dir(&home).unwrap();
    let (bin, command) = install_globally(&root);
    assert_eq!(detected_at_start(&home, &env(&bin)).await, vec![]);
    let icons = [(
        "example-agent".to_owned(),
        CachedIcon {
            from: "https://r.example/icon.svg".to_owned(),
            svg: ICON.to_owned(),
        },
    )]
    .into();
    write_cache(&home, &cache(&[npx_entry()], icons)).unwrap();
    let found = detected_at_start(&home, &env(&bin)).await;
    let written = serde_json::to_value(&found).unwrap();
    let command = command.display().to_string();
    assert_eq!(written[0]["argv"], json!([command, "--acp"]));
    assert_eq!(written[0]["requires"], json!([{ "command": command }]));
    assert_eq!(written[0]["icon"], json!(ICON));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_the_daemon_unpacked_into_its_own_home_is_not_found_again() {
    let folder = tempfile::tempdir().unwrap();
    let home = <localixd_os::Native as localixd_os::Places>::real(folder.path())
        .unwrap()
        .join("home");
    let name = if cfg!(windows) {
        "example-agent.exe"
    } else {
        "example-agent"
    };
    let build = home.join("agents/example-agent/1.2.3").join(name);
    std::fs::create_dir_all(build.parent().unwrap()).unwrap();
    std::fs::write(&build, "build").unwrap();
    #[cfg(unix)]
    std::fs::set_permissions(&build, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
    let mut entry = npx_entry();
    let every: serde_json::Map<String, Value> = localixd_registry::Platform::ALL
        .iter()
        .map(|platform| {
            (
                platform.as_str().to_owned(),
                json!({ "archive": "https://e.example/a.tgz", "cmd": format!("./{name}") }),
            )
        })
        .collect();
    entry["distribution"] = json!({ "binary": every });
    write_cache(&home, &cache(&[entry], BTreeMap::new())).unwrap();
    assert_eq!(
        detected_at_start(&home, &env(build.parent().unwrap())).await,
        vec![]
    );
}
