//! The rig's local client: a client on the machine itself, `localixd acp` against the same
//! `serve`, over the real ACP (no file of the daemon's is touched). It opens projects in the
//! rig's work folder and makes, changes and reads their tasks, asks any other method a scene
//! needs (a chat, a terminal), writes a project's files and runs Git in it as the person would,
//! and can go away and come back as a person closing and opening the app does.

use localixd_conformance::serve::Acp;
use localixd_conformance::{Failure, Home};
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

/// The local client, while it is open.
pub(crate) struct Local {
    daemon: PathBuf,
    acp: Option<Acp>,
    operations: u64,
}

impl Local {
    pub(crate) fn new(daemon: &Path) -> Self {
        Self {
            daemon: daemon.into(),
            acp: None,
            operations: 0,
        }
    }

    fn open(&mut self, home: &Home) -> Result<&mut Acp, Failure> {
        if self.acp.is_none() {
            self.acp = Some(Acp::start(&self.daemon, home, &["acp"])?);
        }
        self.acp
            .as_mut()
            .ok_or_else(|| Failure("the local client did not open".into()))
    }

    /// `method` asked by the local client: its answer's `result`, or its `error` as it came.
    fn ask(&mut self, home: &Home, method: &str, params: &Value) -> Result<Value, Failure> {
        let answer = self.open(home)?.request(method, params)?;
        Ok(answer
            .get("result")
            .map_or_else(|| json!({ "error": answer.get("error") }), Clone::clone))
    }

    fn operation(&mut self) -> String {
        self.operations += 1;
        format!("rig-{}", self.operations)
    }

    /// A command the local client answers, or `None` for one it does not know.
    pub(crate) fn answer(
        &mut self,
        home: &Home,
        name: &str,
        arg: &Value,
    ) -> Result<Option<Value>, Failure> {
        let root = |folder: &Value| home.work().join(folder.as_str().unwrap_or_default());
        let said = match name {
            "openProject" => {
                let path = root(arg);
                std::fs::create_dir_all(&path).map_err(|error| Failure(error.to_string()))?;
                let params = json!({ "path": path });
                self.ask(home, "_ai.localix/projects/open", &params)?
            }
            "createWork" => {
                let params = json!({
                    "operationId": self.operation(), "root": root(&arg["root"]), "title": arg["title"],
                });
                self.ask(home, "_ai.localix/work/create", &params)?
            }
            "updateWork" => {
                let mut params = arg.clone();
                params["operationId"] = json!(self.operation());
                self.ask(home, "_ai.localix/work/update", &params)?
            }
            "getWork" => self.ask(home, "_ai.localix/work/get", &json!({ "workId": arg }))?,
            // Any method of the machine's own client, for a scene a test sets up: a chat, a
            // terminal opened on the machine.
            "call" => {
                let method = arg["method"].as_str().unwrap_or_default();
                self.ask(home, method, &arg["params"])?
            }
            "writeFile" => {
                let path = root(&arg["root"]).join(arg["path"].as_str().unwrap_or_default());
                let text = arg["text"].as_str().unwrap_or_default();
                std::fs::write(&path, text).map_err(|error| Failure(error.to_string()))?;
                json!({ "path": path })
            }
            "git" => git(&root(&arg["root"]), &arg["args"])?,
            "closeLocal" => {
                // Dropping it ends `localixd acp` and its connection to `serve`.
                self.acp = None;
                json!({})
            }
            "reopenLocal" => {
                self.open(home)?;
                json!({})
            }
            _ => return Ok(None),
        };
        Ok(Some(json!({ name: said })))
    }
}

/// `git <args>` run in `folder`, as the person would at a shell: its output, or why it failed.
fn git(folder: &Path, args: &Value) -> Result<Value, Failure> {
    let args: Vec<&str> = args.as_array().map_or_else(Vec::new, |all| {
        all.iter().filter_map(Value::as_str).collect()
    });
    let ran = std::process::Command::new("git")
        .args(["-c", "user.name=Rig", "-c", "user.email=rig@localhost"])
        .args(&args)
        .current_dir(folder)
        .output()
        .map_err(|error| Failure(format!("git: {error}")))?;
    if !ran.status.success() {
        let said = String::from_utf8_lossy(&ran.stderr);
        return Err(Failure(format!("git {}: {said}", args.join(" "))));
    }
    Ok(json!({ "out": String::from_utf8_lossy(&ran.stdout) }))
}
