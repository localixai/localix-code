//! Workspace orientation, project instructions (`AGENTS.md` + `@path` imports), project lookup,
//! relative paths, `apply_patch`, and startup `--project`/`--cwd` flags for `localixd mcp`.

use std::path::Path;
use std::process::Command;

use localixd_conformance::Home;
use localixd_conformance::serve::Serve;
use serde_json::json;

use crate::harness::McpProc;

fn init_git_repo(root: &Path) {
    let run_git = |args: &[&str]| {
        let out = Command::new("git")
            .args(args)
            .current_dir(root)
            .env("GIT_AUTHOR_NAME", "Test")
            .env("GIT_AUTHOR_EMAIL", "test@example.com")
            .env("GIT_COMMITTER_NAME", "Test")
            .env("GIT_COMMITTER_EMAIL", "test@example.com")
            .output()
            .unwrap();
        assert!(out.status.success(), "git {args:?}: {out:?}");
    };
    run_git(&["init", "-q"]);
    std::fs::create_dir_all(root.join("docs")).unwrap();
    std::fs::create_dir_all(root.join("src")).unwrap();
    std::fs::create_dir_all(root.join("sub")).unwrap();
    std::fs::write(
        root.join("AGENTS.md"),
        "Root rule: keep pure.\n@docs/extra.md\n",
    )
    .unwrap();
    std::fs::write(
        root.join("docs/extra.md"),
        "Imported guide.\n@../AGENTS.md\n",
    )
    .unwrap();
    std::fs::write(root.join("sub/AGENTS.md"), "Subdir rule: test well.\n").unwrap();
    std::fs::write(root.join("src/lib.rs"), "pub fn answer() -> u32 { 41 }\n").unwrap();
    run_git(&["add", "."]);
    run_git(&["commit", "-q", "-m", "initial"]);
}

#[test]
fn workspace_loads_instructions_imports_and_resolves_relative_tools() {
    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let repo = tempfile::tempdir().unwrap();
    let root = repo.path().canonicalize().unwrap();
    init_git_repo(&root);
    let plain = tempfile::tempdir().unwrap();

    let mut mcp = McpProc::spawn(home.path(), &[]);

    let sub = root.join("sub");
    let (oriented, err) = mcp.call_tool(
        "workspace",
        &json!({ "action": "use", "path": sub.display().to_string() }),
    );
    assert!(!err, "{oriented}");
    assert!(oriented.contains("workspace:"), "{oriented}");
    assert!(oriented.contains("git:"), "{oriented}");
    assert!(oriented.contains("Root rule: keep pure."), "{oriented}");
    assert!(oriented.contains("Imported guide."), "{oriented}");
    assert!(oriented.contains("Subdir rule: test well."), "{oriented}");

    let (oriented_root, err) = mcp.call_tool(
        "workspace",
        &json!({ "action": "use", "path": root.display().to_string() }),
    );
    assert!(!err, "{oriented_root}");
    assert!(oriented_root.contains("AGENTS.md"), "{oriented_root}");
    assert!(oriented_root.contains("src/"), "{oriented_root}");

    let patch = "\
*** Begin Patch
*** Update File: src/lib.rs
@@
-pub fn answer() -> u32 { 41 }
+pub fn answer() -> u32 { 42 }
*** End Patch
";
    let (edited, err) = mcp.call_tool("apply_patch", &json!({ "patch": patch }));
    assert!(!err, "{edited}");
    assert!(edited.contains("M src/lib.rs"), "{edited}");
    assert_eq!(
        std::fs::read_to_string(root.join("src/lib.rs")).unwrap(),
        "pub fn answer() -> u32 { 42 }\n"
    );

    let (pwd, err) = mcp.call_tool("bash", &json!({ "command": "pwd" }));
    assert!(!err, "{pwd}");
    assert!(pwd.contains("Exit code: 0"), "{pwd}");
    assert!(pwd.contains(&root.display().to_string()), "{pwd}");

    let (no_inst, err) = mcp.call_tool(
        "workspace",
        &json!({ "action": "use", "path": plain.path().display().to_string() }),
    );
    assert!(!err, "{no_inst}");
    assert!(no_inst.contains("Instructions: none found"), "{no_inst}");
}

#[test]
fn list_projects_switch_by_project_and_startup_flags() {
    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let holder = tempfile::tempdir().unwrap();
    let project_root = holder.path().join("alpha-app");
    std::fs::create_dir_all(project_root.join("sub")).unwrap();
    std::fs::write(project_root.join("sub/note.txt"), "from-sub\n").unwrap();
    let canonical = project_root.canonicalize().unwrap();

    let mut first = McpProc::spawn(home.path(), &[]);
    let (opened, err) = first.call_tool(
        "workspace",
        &json!({ "action": "use", "path": canonical.display().to_string() }),
    );
    assert!(!err, "{opened}");
    drop(first);

    let mut second = McpProc::spawn(home.path(), &[]);
    let (projects, err) = second.call_tool("workspace", &json!({ "action": "projects" }));
    assert!(!err, "{projects}");
    assert!(projects.contains("alpha-app"), "{projects}");

    let (switched, err) = second.call_tool(
        "workspace",
        &json!({ "action": "use", "project": "alpha-app", "path": "sub" }),
    );
    assert!(!err, "{switched}");
    assert!(switched.contains("note.txt"), "{switched}");

    let (note, err) = second.call_tool("bash", &json!({ "command": "cat note.txt" }));
    assert!(!err, "{note}");
    assert!(note.contains("from-sub"), "{note}");
    drop(second);

    let mut flagged = McpProc::spawn(home.path(), &["--project", "alpha-app", "--cwd", "sub"]);
    let list = flagged.request("tools/list", &json!({}));
    assert!(list["result"]["tools"].is_array(), "{list}");
    let (note2, err) = flagged.call_tool("bash", &json!({ "command": "cat note.txt" }));
    assert!(!err, "{note2}");
    assert!(note2.contains("from-sub"), "{note2}");
}

/// A project's instructions bring in the project's own files and no others: a line that names one
/// outside it, by an absolute path, from the home, by `..` or through a link, stays as written.
#[test]
fn instructions_import_files_of_their_own_project_only() {
    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let outside = tempfile::tempdir().unwrap();
    let outside = outside.path().canonicalize().unwrap();
    std::fs::write(outside.join("outside.txt"), "OUTSIDE-TEXT\n").unwrap();
    let repo = tempfile::tempdir().unwrap();
    let root = repo.path().canonicalize().unwrap();
    init_git_repo(&root);
    let absolute = format!("@{}/outside.txt", outside.display());
    let climbing = format!(
        "@../{}/outside.txt",
        outside.file_name().unwrap().to_str().unwrap()
    );
    std::fs::write(
        root.join("AGENTS.md"),
        format!("Root rule.\n{absolute}\n{climbing}\n@~/outside.txt\n@docs/extra.md\n"),
    )
    .unwrap();
    std::fs::write(
        root.join("docs/extra.md"),
        format!("Imported guide.\n{absolute}\n@link.txt\n"),
    )
    .unwrap();
    std::fs::write(root.join("docs/shared.md"), "Shared guide.\n").unwrap();
    std::fs::write(
        root.join("sub/AGENTS.md"),
        "Subdir rule.\n@../docs/shared.md\n",
    )
    .unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(outside.join("outside.txt"), root.join("docs/link.txt")).unwrap();

    let mut mcp = McpProc::spawn(home.path(), &[]);
    let (oriented, err) = mcp.call_tool(
        "workspace",
        &json!({ "action": "use", "path": root.join("sub").display().to_string() }),
    );
    assert!(!err, "{oriented}");
    assert!(!oriented.contains("OUTSIDE-TEXT"), "{oriented}");
    for line in [&absolute, &climbing, "@~/outside.txt", "@link.txt"] {
        assert!(oriented.contains(line), "{line} as written: {oriented}");
    }
    for text in [
        "Root rule.",
        "Imported guide.",
        "Subdir rule.",
        "Shared guide.",
    ] {
        assert!(oriented.contains(text), "{text}: {oriented}");
    }
    assert!(!oriented.contains("@docs/extra.md"), "{oriented}");
}
