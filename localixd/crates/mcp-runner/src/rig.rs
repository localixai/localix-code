//! A daemon in memory for this crate's tests: files and folders answered as `localixd serve`
//! answers `_ai.localix/files/*`, where any call can be refused, be given up on as too slow, lose its
//! connection, before or after it is done, or never be answered.

use std::collections::{BTreeMap, BTreeSet};
use std::io;

use futures::channel::mpsc;
use futures::{SinkExt as _, StreamExt as _};
use localixd_contracts::ext::files::CHANGE_LATE;
use serde_json::{Value, json};
use tokio::task::JoinHandle;

use crate::client::ClientHandle;
use crate::pool::Target;

/// What becomes of one call.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Fate {
    Done,
    /// Refused by the machine: nothing done (a full disk, a folder that takes no file).
    Refused,
    /// The connection drops before it is done.
    LostBefore,
    /// The connection drops after it is done, its answer never sent.
    LostAfter,
    /// Refused as too slow, a change done all the same before the next one, or at the end.
    Late,
    /// Never answered, the connection as open as before.
    Silent,
}

/// Decides a call's fate by its number, from 0 and reads counted, its method and its `path`.
pub(crate) type Judge = Box<dyn FnMut(usize, &str, &str) -> Fate + Send>;

/// The daemon's machine, and what it was asked.
pub(crate) struct Machine {
    pub(crate) files: BTreeMap<String, String>,
    /// Who may use each file: the path a file had at first, `NEW` for one a write made.
    access: BTreeMap<String, String>,
    /// Every text each access was ever given to.
    pub(crate) held: BTreeSet<(String, String)>,
    folders: BTreeSet<String>,
    separator: char,
    judge: Judge,
    /// Runs after each write: someone else at work on the machine.
    pub(crate) after_write: Option<fn(&mut BTreeMap<String, String>)>,
    calls: usize,
    /// Whether nothing is answered any more.
    silent: bool,
    /// A change still to be made though it was refused: its method, `root`, `path` and params.
    late: Option<(String, String, String, Value)>,
    /// The `root` and `path` of every read.
    pub(crate) reads: Vec<(String, String)>,
}

type Answered = Result<Value, (i64, String)>;

const CONFLICT: i64 = -32010;

/// What a read that took too long is refused with.
const LATE: &str = "Internal error: the read did not answer within 2s";

/// The access of a file a write made.
const NEW: &str = "new";

impl Machine {
    /// A Unix machine with these files in `/w`, which is there.
    pub(crate) fn unix(files: &[(&str, &str)], judge: Judge) -> Self {
        Self::new('/', &["/", "/w"], files, judge)
    }

    /// A machine with these folders and files.
    pub(crate) fn new(
        separator: char,
        folders: &[&str],
        files: &[(&str, &str)],
        judge: Judge,
    ) -> Self {
        Self {
            files: files
                .iter()
                .map(|(path, text)| ((*path).to_owned(), (*text).to_owned()))
                .collect(),
            access: files
                .iter()
                .map(|(path, _)| ((*path).to_owned(), (*path).to_owned()))
                .collect(),
            held: BTreeSet::new(),
            folders: folders.iter().map(|&dir| dir.to_owned()).collect(),
            separator,
            judge,
            after_write: None,
            calls: 0,
            silent: false,
            late: None,
            reads: Vec::new(),
        }
    }

    /// Serves one connection until it is dropped; the machine is given back as it was left.
    pub(crate) async fn serve(self, os: &str, home: &str, cwd: &str) -> (Target, JoinHandle<Self>) {
        let (to_daemon, from_client) = mpsc::channel::<String>(8);
        let (to_client, from_daemon) = mpsc::channel::<String>(8);
        let serving = tokio::spawn(self.answer_all(from_client, to_client));
        let sink = to_daemon.sink_map_err(io::Error::other);
        let lines = (Box::pin(sink) as _, Box::pin(from_daemon.map(Ok)) as _);
        let client = ClientHandle::connect(lines).await.unwrap();
        let info = json!({
            "os": os, "kernel": "1", "arch": "x64", "name": "Box", "hostname": "box",
            "cpus": 1, "memory": 1024, "home": home,
            "daemon": {
                "version": "0.1.0", "startedAt": "2026-11-29T09:00:00Z", "uptimeSeconds": 1
            },
        });
        let target = Target {
            device_id: None,
            client,
            info: serde_json::from_value(info).unwrap(),
            cwd: Some(cwd.to_owned()),
        };
        (target, serving)
    }

    async fn answer_all(
        mut self,
        mut asked: mpsc::Receiver<String>,
        mut to_client: mpsc::Sender<String>,
    ) -> Self {
        while let Some(line) = asked.next().await {
            let call: Value = serde_json::from_str(&line).unwrap();
            let method = call["method"].as_str().unwrap();
            let Some(answer) = self.answer(method, &call["params"]) else {
                break;
            };
            if self.silent {
                continue;
            }
            let line = match answer {
                Ok(result) => json!({ "jsonrpc": "2.0", "id": call["id"], "result": result }),
                Err((code, message)) => json!({
                    "jsonrpc": "2.0", "id": call["id"],
                    "error": { "code": code, "message": message },
                }),
            };
            // The client may be gone: the call was the last of a patch that was cut.
            if to_client.send(line.to_string()).await.is_err() {
                break;
            }
        }
        self.make_late();
        self
    }

    /// The answer to one call; none when the connection drops instead.
    fn answer(&mut self, method: &str, params: &Value) -> Option<Answered> {
        let root = params["root"].as_str().unwrap_or_default().to_owned();
        // What a copy makes is what the call is about.
        let about = params["path"].as_str().or(params["to"].as_str());
        let path = about.unwrap_or_default().to_owned();
        let changing = matches!(
            method,
            "_ai.localix/files/write"
                | "_ai.localix/files/mkdir"
                | "_ai.localix/files/copy"
                | "_ai.localix/files/rename"
                | "_ai.localix/files/delete"
        );
        if method == "initialize" {
            return Some(Ok(json!({})));
        }
        let number = self.calls;
        self.calls += 1;
        let fate = (self.judge)(number, method, &path);
        if fate == Fate::Silent {
            self.silent = true;
        }
        if !changing {
            return match fate {
                Fate::Late => Some(Err((-32603, LATE.to_owned()))),
                Fate::Refused => Some(Err((-32603, "Internal error".to_owned()))),
                Fate::LostBefore | Fate::LostAfter => None,
                Fate::Done | Fate::Silent => Some(self.told(method, root, path)),
            };
        }
        self.make_late();
        match fate {
            Fate::Done => Some(self.changed(method, &root, &path, params)),
            Fate::Refused => Some(Err((-32603, "Internal error".to_owned()))),
            Fate::LostBefore => None,
            Fate::Late => {
                self.late = Some((method.to_owned(), root, path, params.clone()));
                Some(Err((-32603, format!("Internal error: {CHANGE_LATE}"))))
            }
            Fate::Silent => Some(Ok(Value::Null)),
            Fate::LostAfter => {
                let _unsaid = self.changed(method, &root, &path, params);
                None
            }
        }
    }

    fn told(&mut self, method: &str, root: String, path: String) -> Answered {
        match method {
            "_ai.localix/files/read" => {
                let file = self.at(&root, &path)?;
                self.reads.push((root, path));
                if self.folders.contains(&file) {
                    return Err((-32602, "Invalid params: not a file".to_owned()));
                }
                let missing = || (-32002, "Resource not found: it".to_owned());
                let text = self.files.get(&file).ok_or_else(missing)?;
                Ok(json!({
                    "size": text.len(), "modified": 1, "text": text, "hash": hash(text),
                    "binary": false, "tooLarge": false,
                }))
            }
            other => Err((-32601, format!("the rig does not answer {other}"))),
        }
    }

    fn make_late(&mut self) {
        if let Some((method, root, path, params)) = self.late.take() {
            let _unsaid = self.changed(&method, &root, &path, &params);
        }
    }

    /// What a change answers, once it is made and each text with its access is noted.
    fn changed(&mut self, method: &str, root: &str, path: &str, params: &Value) -> Answered {
        let answer = self.change(method, root, path, params);
        for (path, text) in &self.files {
            let access = self.access.get(path).map_or(NEW, String::as_str);
            self.held.insert((text.clone(), access.to_owned()));
        }
        answer
    }

    fn change(&mut self, method: &str, root: &str, path: &str, params: &Value) -> Answered {
        let file = self.at(root, path)?;
        match method {
            "_ai.localix/files/write" => {
                if self.files.get(&file).map(|text| hash(text)).as_deref()
                    != params["base"].as_str()
                {
                    return Err((
                        CONFLICT,
                        "the file changed since the version given".to_owned(),
                    ));
                }
                let text = params["text"].as_str().unwrap().to_owned();
                self.files.insert(file, text);
                if let Some(after_write) = self.after_write {
                    after_write(&mut self.files);
                }
            }
            "_ai.localix/files/copy" | "_ai.localix/files/rename" => {
                let missing = || (-32002, "Resource not found: it".to_owned());
                let from = self.at(root, params["from"].as_str().unwrap_or_default())?;
                if self.folders.contains(&from) && !self.files.contains_key(&file) {
                    self.move_folder(&from, &file);
                    return Ok(json!({}));
                }
                let text = self.files.get(&from).ok_or_else(missing)?.clone();
                let folder = file.rsplit_once(self.separator).map_or("", |(dir, _)| dir);
                if !self.folders.contains(folder) {
                    return Err(missing());
                }
                if self.files.contains_key(&file) || self.folders.contains(&file) {
                    let words = "Invalid params: something by that name is already there";
                    return Err((-32602, words.to_owned()));
                }
                let access = self.access.get(&from).map_or(NEW, String::as_str);
                self.access.insert(file.clone(), access.to_owned());
                if method == "_ai.localix/files/rename" {
                    self.files.remove(&from);
                    self.access.remove(&from);
                }
                self.files.insert(file, text);
            }
            "_ai.localix/files/delete" => {
                let missing = || (-32002, "Resource not found: it".to_owned());
                let inside = format!("{file}{}", self.separator);
                if self
                    .files
                    .keys()
                    .chain(&self.folders)
                    .any(|at| at.starts_with(&inside))
                {
                    return Err((-32602, "Invalid params: the folder is not empty".to_owned()));
                }
                if self.folders.remove(&file) {
                    return Ok(json!({}));
                }
                self.files.remove(&file).ok_or_else(missing)?;
                self.access.remove(&file);
            }
            _mkdir => {
                let mut at = root.trim_end_matches(self.separator).to_owned();
                for name in path.split('/') {
                    at = format!("{at}{}{name}", self.separator);
                    if self.files.contains_key(&at) {
                        return Err((-32602, "Invalid params: not a folder".to_owned()));
                    }
                    self.folders.insert(at.clone());
                }
            }
        }
        let text = params["text"].as_str().unwrap_or_default();
        Ok(json!({ "hash": hash(text), "size": 1 }))
    }

    /// Moves a folder with all it holds.
    fn move_folder(&mut self, from: &str, to: &str) {
        let inside = format!("{from}{}", self.separator);
        let moved = |at: String| match at.strip_prefix(from) {
            Some(rest) if at == from || at.starts_with(&inside) => format!("{to}{rest}"),
            _ => at,
        };
        let renamed = |map: BTreeMap<String, String>| {
            let map = map.into_iter().map(|(at, value)| (moved(at), value));
            map.collect()
        };
        self.files = renamed(std::mem::take(&mut self.files));
        self.access = renamed(std::mem::take(&mut self.access));
        let folders = std::mem::take(&mut self.folders);
        self.folders = folders.into_iter().map(moved).collect();
    }

    /// The path a call is about, its root a folder that is there.
    fn at(&self, root: &str, path: &str) -> Result<String, (i64, String)> {
        if self.files.contains_key(root) {
            return Err((-32602, "Invalid params: not a folder".to_owned()));
        }
        if !self.folders.contains(root) {
            let words = "Invalid params: no such folder on this machine";
            return Err((-32602, words.to_owned()));
        }
        let root = root.trim_end_matches(self.separator);
        Ok(format!("{root}{}{path}", self.separator))
    }
}

/// A version of a text: here the text itself.
fn hash(text: &str) -> String {
    format!("version of {text}")
}
