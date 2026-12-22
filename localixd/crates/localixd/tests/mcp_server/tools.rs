//! Remote `workspace`, `apply_patch`, and `bash` end-to-end tool checks for `code-mcp`.

use std::fmt::Write as _;
use std::path::{Path, PathBuf};

use localixd_http::Client as HttpClient;
use serde_json::json;
use tokio::io::AsyncWriteExt as _;
use tokio::net::TcpStream;

use crate::call_tool;

pub(crate) async fn check_workspace_files_and_shell(
    http: &HttpClient,
    resource: &str,
    token: &str,
) -> tempfile::TempDir {
    let work = tempfile::tempdir().unwrap();
    let work_path = work.path().canonicalize().unwrap();
    std::fs::write(
        work_path.join("AGENTS.md"),
        "# Rules\nAlways test remote MCP.\n",
    )
    .unwrap();

    let (is_err, ws_text) = call_tool(
        http,
        resource,
        token,
        20,
        "workspace",
        json!({ "action": "use", "path": work_path.to_string_lossy() }),
    )
    .await;
    assert!(!is_err, "workspace use failed: {ws_text}");
    assert!(ws_text.contains("Always test remote MCP."), "{ws_text}");

    let add_patch = "\
*** Begin Patch
*** Add File: hello.txt
+alpha
+beta
*** End Patch
";
    let (is_err, written) = call_tool(
        http,
        resource,
        token,
        21,
        "apply_patch",
        json!({ "patch": add_patch }),
    )
    .await;
    assert!(!is_err, "apply_patch add failed: {written}");

    let edit_patch = "\
*** Begin Patch
*** Update File: hello.txt
@@
 alpha
-beta
+gamma
*** End Patch
";
    let (is_err, edited) = call_tool(
        http,
        resource,
        token,
        22,
        "apply_patch",
        json!({ "patch": edit_patch }),
    )
    .await;
    assert!(!is_err, "apply_patch update failed: {edited}");

    let (is_err, sh_out) = call_tool(
        http,
        resource,
        token,
        24,
        "bash",
        json!({ "command": "cat hello.txt" }),
    )
    .await;
    assert!(!is_err, "bash failed: {sh_out}");
    assert!(
        sh_out.contains("alpha") && sh_out.contains("gamma"),
        "{sh_out}"
    );
    work
}

/// Asks for a patch of many files in `folder` and closes the connection once its first file is
/// made: the files it is to make.
pub(crate) async fn hang_up_on_a_patch(port: u16, token: &str, folder: &Path) -> Vec<PathBuf> {
    let files: Vec<PathBuf> = (100..300).map(|n| folder.join(format!("{n}"))).collect();
    let mut patch = "*** Begin Patch\n".to_owned();
    for file in &files {
        write!(patch, "*** Add File: {}\n+text\n", file.display()).unwrap();
    }
    patch.push_str("*** End Patch\n");
    let call = json!({ "name": "apply_patch", "arguments": { "patch": patch } });
    let body = json!({ "jsonrpc": "2.0", "id": 90, "method": "tools/call", "params": call });
    let body = body.to_string();
    let head = format!(
        "POST /computer HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAuthorization: Bearer {token}\r\n\
         Content-Type: application/json\r\nContent-Length: {}\r\n\r\n",
        body.len()
    );
    let mut stream = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    stream.write_all((head + &body).as_bytes()).await.unwrap();
    while !files[0].exists() {
        tokio::time::sleep(std::time::Duration::from_millis(1)).await;
    }
    files
}
