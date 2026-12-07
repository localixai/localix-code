//! A batch file run on Windows (`ProcessTree::command`): found by `PATHEXT` from a bare name,
//! and given each argument whole through the command interpreter, whatever characters it holds,
//! so an argument is never a command of its own.

use localixd_process::{Ended, Exit, Program, Run, run};

/// Says each of its first three arguments on a line as the interpreter gave them to it.
const SAYS: &str = "@echo off\r\necho(%1\r\necho(%2\r\necho(%3\r\n";

#[tokio::test]
async fn a_batch_file_on_path_gets_each_argument_whole_and_runs_none() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("says.cmd"), SAYS).unwrap();
    let root = std::env::var("SYSTEMROOT").unwrap();
    let path = format!(r"{};{root}\System32", dir.path().display());
    let program = Program::new("says")
        .args(["a&echo injected", "%PATH%", r#"say "hi" ^|"#])
        .env([("PATH", path.as_str()), ("SYSTEMROOT", root.as_str())]);
    let output = run(&Run::new(program)).await.unwrap();
    assert_eq!(output.ended, Ended::Exit(Exit::Code(0)), "{output:?}");
    assert_eq!(
        String::from_utf8_lossy(&output.stdout),
        "\"a&echo injected\"\r\n\"%PATH%\"\r\n\"say \\\"hi\\\" ^|\"\r\n"
    );
}
