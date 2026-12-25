//! The running daemon of a case: `serve` on its own home with the TCP port open, two projects'
//! folders (`a`, `b`), and the device `ci` with a token, allowed to change tasks (`sessions
//! configure`) and narrowed or widened by `devices set` as a person would. And a client's copy
//! of a project's tasks ([`Mirror`]), kept as a client of the contract keeps one: the lists' pages,
//! then `work/since` from their cursor, starting again from the lists on `reset`.

use std::collections::BTreeMap;
use std::process::Stdio;

use localixd_conformance::Home;
use serde_json::{Value, json};
use tokio::process::{Child, Command};

use super::WITHIN;
use super::wire::Client;

/// The daemon, its home, the port and `ci`'s token.
pub(crate) struct Rig {
    home: Home,
    serve: Option<Child>,
    port: u16,
    token: String,
    /// The two projects' roots, by their real paths.
    pub(crate) a: String,
    pub(crate) b: String,
}

fn daemon(home: &Home, args: &[&str]) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_localixd"));
    command
        .args(args)
        .env("LOCALIXD_HOME", home.path())
        .env("LOCALIXD_LOG", "warn")
        .env("LOCALIXD_LOG_FILE", home.path().join("daemon.log"))
        .env("LOCALIXD_REGISTRY_URL", "file:///nonexistent/registry.json")
        .stdin(Stdio::null())
        .kill_on_drop(true);
    command
}

fn free_port() -> u16 {
    let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
    listener.local_addr().unwrap().port()
}

impl Rig {
    /// A home with both folders and `ci`, and `serve` once it answers.
    pub(crate) async fn start() -> Self {
        let home = Home::new();
        let port = free_port();
        home.settings(&format!("[listen]\ntcp = \"127.0.0.1:{port}\"\n"))
            .unwrap();
        let folder = |name: &str| {
            let path = home.work().join(name);
            std::fs::create_dir_all(&path).unwrap();
            path.display().to_string()
        };
        let (a, b) = (folder("a"), folder("b"));
        let mut rig = Self {
            home,
            serve: None,
            port,
            token: String::new(),
            a,
            b,
        };
        let added = rig.cli(&["devices", "add", "ci", "--token"]).await;
        rig.token = added.lines().nth(1).unwrap().to_owned();
        rig.cli(&["devices", "allow", "ci", "sessions.configure"])
            .await;
        rig.serve().await;
        rig
    }

    /// The agent keeps its sessions in a file from now on, as the agents people run do: the daemon
    /// started again finds them. For a rig whose agent was not started yet.
    pub(crate) async fn keeping_sessions(self) -> Self {
        self.with_agent("").await
    }

    /// The same of an agent that speaks ACP v1 (`localixd_testkit::agent`).
    pub(crate) async fn speaking_v1(self) -> Self {
        self.with_agent(", FAKE_AGENT_ACP = \"1\"").await
    }

    async fn with_agent(mut self, more: &str) -> Self {
        self.home.agent_keeps_sessions(more).unwrap();
        self.restart().await;
        self
    }

    /// The command line run to its end, with what it printed; a failure fails the test.
    pub(crate) async fn cli(&self, args: &[&str]) -> String {
        let ran = tokio::time::timeout(WITHIN, daemon(&self.home, args).output())
            .await
            .unwrap()
            .unwrap();
        assert!(
            ran.status.success(),
            "{args:?}: {}",
            String::from_utf8_lossy(&ran.stderr)
        );
        String::from_utf8(ran.stdout).unwrap()
    }

    async fn serve(&mut self) {
        self.serve = Some(daemon(&self.home, &["serve"]).spawn().unwrap());
        let socket = self.home.path().join("daemon.sock");
        tokio::time::timeout(WITHIN, async {
            while localixd_transport::Socket::connect(&socket, 1024)
                .await
                .is_err()
            {
                tokio::time::sleep(std::time::Duration::from_millis(20)).await;
            }
        })
        .await
        .unwrap();
    }

    /// A daemon that serves on its own on this home (`acp --embedded`), and its one client.
    pub(crate) async fn embedded(&self) -> (Child, Client) {
        let mut child = daemon(&self.home, &["acp", "--embedded"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let (from, to) = (child.stdout.take().unwrap(), child.stdin.take().unwrap());
        let limit = localixd_transport::CLIENT_MESSAGE_BYTES;
        let lines = localixd_transport::over(from, to, limit);
        (child, Client::stdio(lines).await)
    }

    /// Ends `serve` as a person's signal does and starts it again on the same home.
    pub(crate) async fn restart(&mut self) {
        let mut serve = self.serve.take().unwrap();
        localixd_conformance::ending::ask_to_end(serve.id().unwrap()).unwrap();
        tokio::time::timeout(WITHIN, serve.wait())
            .await
            .unwrap()
            .unwrap();
        self.serve().await;
    }

    /// Ends `serve` with no word to it, as a power cut does, and starts it again.
    pub(crate) async fn crash(&mut self) {
        let mut serve = self.serve.take().unwrap();
        localixd_conformance::ending::kill_now(serve.id().unwrap()).unwrap();
        tokio::time::timeout(WITHIN, serve.wait())
            .await
            .unwrap()
            .unwrap();
        self.serve().await;
    }

    /// `local`, on the socket.
    pub(crate) async fn local(&self) -> Client {
        Client::local(&self.home.path().join("daemon.sock")).await
    }

    /// `ci`, on the TCP port with its token (the port is taken just after the socket answers).
    pub(crate) async fn ci(&self) -> Client {
        tokio::time::timeout(WITHIN, async {
            while tokio::net::TcpStream::connect(("127.0.0.1", self.port))
                .await
                .is_err()
            {
                tokio::time::sleep(std::time::Duration::from_millis(20)).await;
            }
        })
        .await
        .unwrap();
        Client::token(self.port, &self.token).await
    }
}

/// A client's copy of one project's tasks and the cursor it continues from.
pub(crate) struct Mirror {
    root: String,
    /// Every task held, archived ones too, by id.
    pub(crate) tasks: BTreeMap<String, Value>,
    cursor: Value,
}

impl Mirror {
    /// Read whole from the lists: every page of the open tasks, then of the archived ones.
    pub(crate) async fn load(client: &mut Client, root: &str) -> Self {
        let mut mirror = Self {
            root: root.to_owned(),
            tasks: BTreeMap::new(),
            cursor: Value::Null,
        };
        mirror.reload(client).await;
        mirror
    }

    async fn reload(&mut self, client: &mut Client) {
        self.tasks.clear();
        self.cursor = Value::Null;
        for archived in [false, true] {
            let mut page = Value::Null;
            loop {
                let mut params = json!({ "root": self.root, "archived": archived });
                if !page.is_null() {
                    params["page"] = page;
                }
                let listed = client.result("_ai.localix/work/list", &params).await;
                if self.cursor.is_null() {
                    self.cursor = listed["cursor"].clone();
                }
                self.hold(&listed["work"]);
                page = listed.get("nextPage").cloned().unwrap_or(Value::Null);
                if page.is_null() {
                    break;
                }
            }
        }
    }

    /// Takes `tasks` of its project in, each as it is now; `since` gives every project's.
    pub(crate) fn hold(&mut self, tasks: &Value) {
        for task in tasks.as_array().unwrap() {
            if task["root"] != self.root.as_str() {
                continue;
            }
            self.tasks
                .insert(task["workId"].as_str().unwrap().to_owned(), task.clone());
        }
    }

    /// `work/since` from the cursor held; a reset reads the lists again. Answers every task the
    /// answer gave, of any project the device may read, or `None` for a reset.
    pub(crate) async fn catch_up(&mut self, client: &mut Client) -> Option<Vec<Value>> {
        let since = client
            .result("_ai.localix/work/since", &json!({ "cursor": self.cursor }))
            .await;
        if since.get("reset") == Some(&json!(true)) {
            assert_eq!(since["work"], json!([]), "a reset gives no task: {since}");
            self.reload(client).await;
            return None;
        }
        self.cursor = since["cursor"].clone();
        let changed = since["work"].as_array().unwrap().clone();
        self.hold(&since["work"]);
        for gone in since["deleted"].as_array().into_iter().flatten() {
            self.tasks.remove(gone["workId"].as_str().unwrap());
        }
        Some(changed)
    }
}
