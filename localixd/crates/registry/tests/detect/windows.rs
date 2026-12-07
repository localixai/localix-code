//! A Windows machine: `PATH` in Windows' form (`;`, `\`), commands by the names a program has
//! there (`.cmd`, `.exe`), npm's global install a cmd shim beside its `node_modules` and never a
//! link, and a harness found there named as Windows writes the path.

use super::entries::{entry, npx_json};
use super::tree::{Node, Tree, manifest, text};
use super::{PKG, argv};
use localixd_registry::{DetectMachine, Entry, How, Platform, detect_with};
use serde_json::json;

/// npm's global folder, as the tree (and the daemon's reads) name it: with `/`.
const NPM: &str = "C:/Users/me/AppData/Roaming/npm";

/// The shim npm writes for a command whose bin is a script (`cmd-shim`).
const CMD_SHIM: &str = "@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n\
:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\nIF EXIST \"%dp0%\\node.exe\" (\r\n  \
SET \"_prog=%dp0%\\node.exe\"\r\n) ELSE (\r\n  SET \"_prog=node\"\r\n  \
SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\nendLocal & goto #_undefined_# 2>NUL || \
title %COMSPEC% & \"%_prog%\"  \"%dp0%\\node_modules\\@example\\agent\\bin\\run.js\" %*\r\n";

fn windows(path: &str) -> DetectMachine {
    DetectMachine {
        path: Some(path.to_owned()),
        platform: Some(Platform::WindowsX86_64),
        excluded: vec!["C:/Users/me/AppData/Local/localixd/agents".to_owned()],
        programs: ["exe", "cmd", "bat", "com"].map(str::to_owned).to_vec(),
    }
}

fn found(entries: &[Entry], spec: Vec<(String, Node)>, path: &str) -> Vec<(Vec<String>, How)> {
    let mut tree = Tree::new(spec, &[]);
    detect_with(entries, &windows(path), |read| tree.answer(read))
        .into_iter()
        .map(|harness| {
            let argv = harness.definition.argv.args();
            let argv = argv.iter().map(|arg| arg.as_str().to_owned()).collect();
            (argv, harness.how)
        })
        .collect()
}

fn npm_tree() -> Vec<(String, Node)> {
    vec![
        // The shell script npm writes for Git's shell, and PowerShell's: no program here.
        (
            format!("{NPM}/example"),
            text("#!/bin/sh\nexec node \"$basedir/node_modules/x\"\n"),
        ),
        (format!("{NPM}/example.ps1"), text("#!/usr/bin/env pwsh\n")),
        (format!("{NPM}/example.cmd"), text(CMD_SHIM)),
        (
            format!("{NPM}{PKG}/bin/run.js"),
            text("#!/usr/bin/env node"),
        ),
        (
            format!("{NPM}{PKG}/package.json"),
            text(manifest(
                "@example/agent",
                &json!({ "example": "bin/run.js" }),
            )),
        ),
    ]
}

#[test]
fn npms_cmd_shim_on_a_windows_path_is_the_package_run_as_windows_names_it() {
    let path = r"C:\Users\me\AppData\Roaming\npm;C:\Windows\System32";
    assert_eq!(
        found(&[entry(&npx_json())], npm_tree(), path),
        vec![(
            argv(&[r"C:\Users\me\AppData\Roaming\npm\example.cmd", "--acp"]),
            How::Npx
        )]
    );
}

#[test]
fn a_build_is_found_by_its_name_with_a_programs_extension() {
    let mut json = npx_json();
    json["id"] = json!("acme-agent");
    json["distribution"] = json!({
        "binary": { "windows-x86_64": { "archive": "https://e.example/a.zip", "cmd": "./acme-agent.exe", "args": ["acp"] } },
    });
    let spec = vec![
        ("C:/Tools/acme/acme-agent.exe".to_owned(), text("build")),
        ("C:/Tools/acme/acme-agent.txt".to_owned(), text("notes")),
    ];
    assert_eq!(
        found(&[entry(&json)], spec, r"C:\Tools\acme\"),
        vec![(argv(&[r"C:\Tools\acme\acme-agent.exe", "acp"]), How::Binary)]
    );
}
