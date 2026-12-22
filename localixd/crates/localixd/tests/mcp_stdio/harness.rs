//! Real-process stdio JSON-RPC client helper for `tests/mcp_stdio.rs`.

use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};

use serde_json::{Value, json};

pub(crate) struct McpProc {
    child: Child,
    /// None once it is closed.
    stdin: Option<ChildStdin>,
    stdout: BufReader<ChildStdout>,
    next_id: u64,
}

impl McpProc {
    pub(crate) fn spawn(home: &Path, extra_args: &[&str]) -> Self {
        let mut cmd = Command::new(env!("CARGO_BIN_EXE_localixd"));
        cmd.arg("mcp")
            .args(extra_args)
            .env("LOCALIXD_HOME", home)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());
        let mut child = cmd.spawn().expect("spawn localixd mcp");
        let stdin = child.stdin.take().expect("stdin");
        let stdout = BufReader::new(child.stdout.take().expect("stdout"));
        Self {
            child,
            stdin: Some(stdin),
            stdout,
            next_id: 1,
        }
    }

    pub(crate) fn send_raw(&mut self, msg: &Value) {
        let line = format!("{msg}\n");
        let stdin = self.stdin.as_mut().expect("stdin is open");
        stdin.write_all(line.as_bytes()).expect("write stdin");
        stdin.flush().expect("flush stdin");
    }

    #[cfg(unix)]
    pub(crate) fn pid(&self) -> u32 {
        self.child.id()
    }

    /// Its standard input once more, for another thread to write to.
    #[cfg(unix)]
    pub(crate) fn stdin(&self) -> std::fs::File {
        use std::os::fd::AsFd as _;
        let stdin = self.stdin.as_ref().expect("stdin is open").as_fd();
        stdin.try_clone_to_owned().expect("another stdin").into()
    }

    /// Closes its standard input and waits until it ends by itself.
    #[cfg(unix)]
    pub(crate) fn end(&mut self) {
        self.stdin = None;
        let _status = self.child.wait().expect("localixd mcp ends");
    }

    pub(crate) fn next_line(&mut self) -> Value {
        let mut buf = String::new();
        let n = self.stdout.read_line(&mut buf).expect("read stdout");
        assert!(n > 0, "localixd mcp closed stdout unexpectedly");
        serde_json::from_str(&buf).unwrap_or_else(|e| panic!("invalid json `{buf}`: {e}"))
    }

    pub(crate) fn request(&mut self, method: &str, params: &Value) -> Value {
        let id = self.next_id;
        self.next_id += 1;
        self.send_raw(&json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params,
        }));
        loop {
            let msg = self.next_line();
            if msg.get("id") == Some(&json!(id)) {
                return msg;
            }
        }
    }

    pub(crate) fn call_tool(&mut self, name: &str, arguments: &Value) -> (String, bool) {
        let reply = self.request(
            "tools/call",
            &json!({ "name": name, "arguments": arguments }),
        );
        let result = reply
            .get("result")
            .unwrap_or_else(|| panic!("expected result for {name}, got {reply}"));
        let text = result["content"][0]["text"]
            .as_str()
            .unwrap_or_default()
            .to_owned();
        let is_error = result["isError"].as_bool().unwrap_or(false);
        (text, is_error)
    }

    pub(crate) fn start_request(&mut self, method: &str, params: &Value) -> u64 {
        let id = self.next_id;
        self.next_id += 1;
        self.send_raw(&json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": method,
            "params": params,
        }));
        id
    }
}

impl Drop for McpProc {
    fn drop(&mut self) {
        let _killed = self.child.kill();
        let _waited = self.child.wait();
    }
}
