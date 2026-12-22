//! What `localixd mcp` answers, whole: the fields a `bash` command is told in, in their order, and
//! the words of every refusal, against a running daemon. Its commands are a Unix shell's.

use std::path::Path;

use localixd_conformance::Home;
use localixd_conformance::serve::Serve;
use serde_json::json;

use crate::harness::McpProc;

/// `text` with the job's id and every time taken out.
fn steady(text: &str, job: &str) -> String {
    let mut out = text.to_owned();
    if !job.is_empty() {
        out = out.replace(job, "JOB");
    }
    for (before, after) in [("\"elapsed_ms\":", ","), ("Wall time: ", "s")] {
        if let Some((head, tail)) = out.split_once(before)
            && let Some((_, rest)) = tail.split_once(after)
        {
            out = format!("{head}{before}N{after}{rest}");
        }
    }
    out
}

#[test]
fn a_command_is_told_whole_whether_it_ended_or_runs_on() {
    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let work = tempfile::tempdir().unwrap();
    let root = work.path().canonicalize().unwrap();
    let mut mcp = McpProc::spawn(home.path(), &["--cwd", &root.display().to_string()]);
    let slow = "a command that should end quickly is more likely stuck, looping, or waiting for \
                input than slow — find why before increasing the timeout";
    for (arguments, failed, text, told) in [
        (
            json!({ "command": "echo one; echo two" }),
            false,
            "Exit code: 0\nWall time: Ns\nDirectory: .\nOutput:\none\ntwo".to_owned(),
            r#""status":"exited","exit_code":0,"job_id":null,"elapsed_ms":N,"total_lines":2,"truncated":false,"output":"one\ntwo""#,
        ),
        (
            json!({ "command": "echo bad; exit 3" }),
            false,
            "Exit code: 3\nWall time: Ns\nDirectory: .\nOutput:\nbad".to_owned(),
            r#""status":"exited","exit_code":3,"job_id":null,"elapsed_ms":N,"total_lines":1,"truncated":false,"output":"bad""#,
        ),
        (
            json!({ "command": "sleep 60", "timeout_seconds": 1 }),
            true,
            format!(
                "Timed out after: 1s (terminated with its process group; {slow})\nDirectory: .\nOutput:"
            ),
            r#""status":"timed_out","exit_code":null,"job_id":null,"elapsed_ms":N,"total_lines":0,"truncated":false,"output":"""#,
        ),
        (
            json!({ "command": "echo on; cat", "timeout_seconds": 1, "description": "Wait" }),
            false,
            "Still running after: 1s (moved to background; inspect with `jobs`)\njob_id: JOB\n\
             Description: Wait\nDirectory: .\nOutput:\non"
                .to_owned(),
            r#""status":"running","exit_code":null,"job_id":"JOB","elapsed_ms":N,"total_lines":1,"truncated":false,"output":"on""#,
        ),
        (
            json!({ "command": "cat", "run_in_background": true }),
            false,
            "Started in background (inspect with `jobs`)\njob_id: JOB\nDirectory: .".to_owned(),
            r#""status":"running","exit_code":null,"job_id":"JOB","elapsed_ms":N,"total_lines":0,"truncated":false,"output":"""#,
        ),
    ] {
        let params = json!({ "name": "bash", "arguments": arguments });
        let answer = mcp.request("tools/call", &params)["result"].clone();
        let structured = &answer["structuredContent"];
        let job = structured["job_id"].as_str().unwrap_or("");
        let said = answer["content"][0]["text"].as_str().unwrap();
        assert_eq!(steady(said, job), text);
        let command = &arguments["command"];
        assert_eq!(
            steady(&structured.to_string(), job),
            format!(
                r#"{{"kind":"bash","command":{command},"directory":".","computer":null,{told}}}"#
            )
        );
        assert_eq!(answer["isError"], failed, "{answer}");
    }
}

#[test]
fn what_is_refused_says_why() {
    let home = Home::new();
    let _serve = Serve::start(Path::new(env!("CARGO_BIN_EXE_localixd")), &home).unwrap();
    let work = tempfile::tempdir().unwrap();
    let root = work.path().canonicalize().unwrap();
    std::fs::write(root.join("a.txt"), "one\n").unwrap();
    std::fs::write(root.join("b.txt"), "two\n").unwrap();
    std::fs::write(root.join("b.bin"), [0_u8, 1, 2]).unwrap();
    let mut mcp = McpProc::spawn(home.path(), &["--cwd", &root.display().to_string()]);
    for (patch, why) in [
        (
            "*** Add File: a.txt\n+x\n",
            "`a.txt` already exists; use `*** Update File:` to modify it",
        ),
        ("*** Delete File: gone.txt\n", "`gone.txt` does not exist"),
        (
            "*** Update File: gone.txt\n@@\n-x\n+y\n",
            "`gone.txt` does not exist",
        ),
        (
            "*** Update File: a.txt\n@@\n-x\n+y\n",
            "could not find these lines in a.txt:\nx\na.txt as it is now:\n     1\tone\nCopy the \
             file's lines exactly, indentation included, without the numbers",
        ),
        (
            "*** Update File: a.txt\n*** Move to: b.txt\n",
            "move destination `b.txt` already exists",
        ),
        (
            "*** Update File: b.bin\n@@\n-x\n+y\n",
            "`b.bin` cannot be patched as UTF-8 text",
        ),
        (
            "*** Delete File: /\n",
            "`/` is a root directory, not a file",
        ),
    ] {
        let patch = format!("*** Begin Patch\n{patch}*** End Patch\n");
        let said = mcp.call_tool("apply_patch", &json!({ "patch": patch }));
        assert_eq!(said, (why.to_owned(), true));
    }
    let no_folder = "Invalid params: no such folder on this machine";
    for (tool, arguments, why) in [
        (
            "workspace",
            json!({ "action": "use", "project": " ", "path": "sub" }),
            "`project` must not be empty",
        ),
        (
            "workspace",
            json!({ "action": "use", "path": "absent" }),
            no_folder,
        ),
        (
            "bash",
            json!({ "command": "true", "workdir": "absent" }),
            no_folder,
        ),
        (
            "jobs",
            json!({ "action": "monitor", "command": "true", "workdir": "absent" }),
            no_folder,
        ),
        (
            "jobs",
            json!({ "action": "read", "job_id": "absent" }),
            "Invalid params: no such terminal",
        ),
    ] {
        let said = mcp.call_tool(tool, &arguments);
        assert_eq!(said, (why.to_owned(), true), "{arguments}");
    }
    let absent = json!({ "action": "use", "project": "absent" });
    let (said, failed) = mcp.call_tool("workspace", &absent);
    assert!(failed && said.starts_with("no project matches `absent`; available projects: "));
    let gone = json!({ "uri": "localix://file/gone.txt" });
    assert_eq!(
        mcp.request("resources/read", &gone)["error"]["message"],
        "Resource not found: localix://file/gone.txt"
    );
}
