//! Paths of both systems resolved, cut, shown and matched.

use PathFlavor::{Posix, Windows};
use serde_json::json;

use super::*;

const HOME: Option<&str> = Some("C:\\Users\\me");
const BASE: Option<&str> = Some("C:\\work\\app");

#[test]
fn a_unix_path_is_resolved_against_the_working_directory_and_home() {
    let resolved = |raw: &str, base: Option<&str>| resolve(Posix, raw, base, Some("/home/a"));
    let app = Some("/work/app");
    assert_eq!(
        resolved("src/main.rs", app).unwrap(),
        "/work/app/src/main.rs"
    );
    assert_eq!(resolved("../b/./c", app).unwrap(), "/work/b/c");
    assert_eq!(resolved("~/notes.md", app).unwrap(), "/home/a/notes.md");
    assert_eq!(resolved("~", app).unwrap(), "/home/a");
    assert_eq!(resolved("/etc/hosts", app).unwrap(), "/etc/hosts");
    assert_eq!(resolved("notes.md", None).unwrap(), "/home/a/notes.md");
    assert_eq!(resolved("a", Some("/")).unwrap(), "/a");
    resolved("", app).unwrap_err();
    resolve(Posix, "a", None, None).unwrap_err();
    resolve(Posix, "~/a", app, None).unwrap_err();
}

#[test]
fn a_windows_path_is_resolved_as_windows_reads_it() {
    for (raw, resolved) in [
        ("src/a.rs", "C:\\work\\app\\src\\a.rs"),
        ("src\\a.rs", "C:\\work\\app\\src\\a.rs"),
        ("..\\b", "C:\\work\\b"),
        ("d:/x", "D:\\x"),
        ("C:\\work", "C:\\work"),
        ("\\\\srv\\share\\x", "\\\\srv\\share\\x"),
        ("~", "C:\\Users\\me"),
        ("~\\x", "C:\\Users\\me\\x"),
        ("~/x", "C:\\Users\\me\\x"),
    ] {
        assert_eq!(
            resolve(Windows, raw, BASE, HOME).unwrap(),
            resolved,
            "{raw}"
        );
    }
    assert_eq!(resolve(Windows, "a", Some("C:\\"), HOME).unwrap(), "C:\\a");
    // Read by a drive's current folder, which no daemon has: refused, never guessed.
    for raw in ["\\x", "/x", "C:x", "C:"] {
        let why = resolve(Windows, raw, BASE, HOME).unwrap_err();
        assert!(why.contains("start it with a drive"), "{why}");
    }
}

#[test]
fn a_path_is_split_and_shown_as_its_system_writes_it() {
    let split = |paths, abs| {
        let (dir, name) = split_parent(paths, abs)?;
        Some(format!("{dir} {name}"))
    };
    assert_eq!(split(Posix, "/a/b").as_deref(), Some("/a b"));
    assert_eq!(split(Posix, "/a").as_deref(), Some("/ a"));
    assert_eq!(split(Posix, "/"), None);
    assert_eq!(split(Windows, "C:\\a").as_deref(), Some("C:\\ a"));
    assert_eq!(split(Windows, "C:\\a\\b").as_deref(), Some("C:\\a b"));
    assert_eq!(split(Windows, "C:\\"), None);

    let app = Some("/work/app");
    assert_eq!(shown(Posix, "/work/app/src/main.rs", app), "src/main.rs");
    assert_eq!(shown(Posix, "/work/app", app), ".");
    assert_eq!(shown(Posix, "/work/app2", app), "/work/app2");
    assert_eq!(shown(Posix, "/etc/hosts", Some("/")), "etc/hosts");
    assert_eq!(shown(Posix, "/etc/hosts", None), "/etc/hosts");
    assert_eq!(shown(Windows, "C:\\Work\\App\\src\\a", BASE), "src\\a");
    assert_eq!(shown(Windows, "D:\\a", BASE), "D:\\a");
}

#[test]
fn the_folders_from_a_repository_down_to_the_working_directory() {
    assert_eq!(
        dir_chain(Posix, Some("/work/repo"), "/work/repo/crates/mcp"),
        ["/work/repo", "/work/repo/crates", "/work/repo/crates/mcp"]
    );
    assert_eq!(dir_chain(Posix, Some("/"), "/a"), ["/", "/a"]);
    assert_eq!(
        dir_chain(Posix, Some("/work/repo"), "/work/repo"),
        ["/work/repo"]
    );
    assert_eq!(
        dir_chain(Posix, Some("/work/other"), "/work/repo"),
        ["/work/repo"]
    );
    assert_eq!(dir_chain(Posix, None, "/work/repo/"), ["/work/repo"]);
    assert_eq!(
        dir_chain(Windows, Some("C:\\r"), "C:\\r\\a"),
        ["C:\\r", "C:\\r\\a"]
    );
}

#[test]
fn a_path_is_inside_a_folder_by_whole_names() {
    assert_eq!(
        inside(Posix, "/work/repo/a/b", "/work/repo").unwrap(),
        "a/b"
    );
    assert_eq!(inside(Posix, "/work/repo/a", "/work/repo/").unwrap(), "a");
    assert_eq!(inside(Posix, "/etc/hosts", "/").unwrap(), "etc/hosts");
    for elsewhere in ["/work/repo", "/work/repo-2/a", "/home/me/a", "/work"] {
        assert_eq!(inside(Posix, elsewhere, "/work/repo"), None, "{elsewhere}");
    }
    assert_eq!(inside(Windows, "C:\\r\\a\\b", "C:\\r").unwrap(), "a/b");
    assert_eq!(inside(Windows, "D:\\r\\a", "C:\\r"), None);
}

fn projects(listed: &[(&str, &str)]) -> Vec<Project> {
    let one = |&(path, name): &(&str, &str)| {
        serde_json::from_value(json!({
            "path": path, "name": name, "pinned": false,
            "openedAt": "2026-11-29T09:00:00Z", "repo": false,
        }))
    };
    listed.iter().map(|project| one(project).unwrap()).collect()
}

#[test]
fn a_project_is_found_by_its_path_its_name_or_the_end_of_its_path() {
    let unix = projects(&[
        ("/work/a/api", "api"),
        ("/work/b/api", "api"),
        ("/work/localix-code", "localix-code"),
    ]);
    let found = |query| match_project(Posix, query, &unix);
    assert_eq!(found("LOCALIX-CODE").unwrap(), "/work/localix-code");
    assert_eq!(found("b/api").unwrap(), "/work/b/api");
    assert_eq!(found("/work/a/api/").unwrap(), "/work/a/api");
    assert!(found("api").unwrap_err().contains("several projects"));
    assert!(found("web").unwrap_err().contains("available projects"));

    let windows = projects(&[("C:\\a\\api", "api"), ("C:\\b\\api", "api")]);
    let found = |query| match_project(Windows, query, &windows);
    assert_eq!(found("c:/A/api").unwrap(), "C:\\a\\api");
    assert_eq!(found("b/api").unwrap(), "C:\\b\\api");
    assert_eq!(found("b\\api").unwrap(), "C:\\b\\api");
}
