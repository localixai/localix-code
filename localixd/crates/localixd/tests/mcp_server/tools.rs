//! Remote `workspace`, `apply_patch`, and `bash` end-to-end tool checks for `code-mcp`.

use localixd_http::Client as HttpClient;
use serde_json::json;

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
