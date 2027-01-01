//! The running shell of a case, in this process: the real adapters on a home of its own, a list of
//! one pack and one shared file, and the fake that hears; its clients are over in-memory lines.

use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::io::Write as _;
use std::time::Duration;

use localixd::adapters::{Accepted, Adapters, Mailbox};
use localixd::log::Logger;
use localixd::shell::{self, MAILBOX, Mail};
use localixd::store::{Queues, StoreLink};
use localixd::voice::{Ears, Installed, Lines, Say, Tell, Voice};
use localixd_contracts::access::DeviceGrant;
use localixd_core::{Came, Core, Input};
use localixd_nets::files::{Files as _, Source};
use localixd_store::SqliteStore;
use localixd_testkit::boot;
use serde_json::{Value, json};
use sha2::{Digest as _, Sha256};
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

use super::WITHIN;
use super::fake::{Fake, Parrot};
use super::server::{PACK, PACK_PATH, Server};
use super::wire::Client;

pub(crate) struct Rig {
    home: tempfile::TempDir,
    list: String,
    shell: Option<(Mailbox, JoinHandle<()>)>,
    /// Its files, as what hears and speaks reads them.
    installed: Option<Installed>,
    pub(crate) server: Server,
}

/// `samples` samples of silence, as a client sends them.
pub(crate) fn sound(samples: usize) -> String {
    localixd_contracts::wire::base64::encode(&vec![0; samples * 2])
}

fn gzipped(bytes: &[u8]) -> Vec<u8> {
    let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::none());
    encoder.write_all(bytes).unwrap();
    encoder.finish().unwrap()
}

fn listed(base: &str, path: &str, bytes: &[u8]) -> Value {
    let digest = Sha256::digest(bytes);
    let digest = digest.iter().fold(String::new(), |mut hex, byte| {
        write!(hex, "{byte:02x}").unwrap();
        hex
    });
    json!({ "url": format!("{base}{path}"), "size": bytes.len(), "sha256": digest })
}

fn with(mut entry: Value, more: &Value) -> Value {
    let more = more.as_object().unwrap().clone();
    entry.as_object_mut().unwrap().extend(more);
    entry
}

/// A file that is not zipped where it is.
const PLAIN: &[u8] = b"as its authors have it";

impl Rig {
    /// A daemon that hears with the fake.
    pub(crate) async fn start() -> Self {
        let (pack, shared) = (gzipped(PACK), gzipped(b"what every pack needs"));
        let routes = BTreeMap::from([
            (PACK_PATH.to_owned(), pack.clone()),
            ("/shared.bin.gz".to_owned(), shared.clone()),
            ("/one.onnx.gz".to_owned(), pack.clone()),
            ("/two.json".to_owned(), PLAIN.to_vec()),
        ]);
        let server = Server::start(routes).await;
        let base = &server.base;
        let languages = json!([{ "code": "en", "name": "English" },
                               { "code": "ru", "name": "Russian" }]);
        let list = json!({
            "shared": [with(listed(base, "/shared.bin.gz", &shared), &json!({ "file": "shared.bin" }))],
            "packs": [with(listed(base, PACK_PATH, &pack), &json!({ "id": "en-ru", "languages": languages }))],
            "speech": [with(listed(base, "/one.onnx.gz", &pack), &json!({ "file": "one.onnx" })),
                       with(listed(base, "/two.json", PLAIN), &json!({ "file": "two.json" }))],
        });
        let mut rig = Self {
            home: tempfile::tempdir().unwrap(),
            list: list.to_string(),
            shell: None,
            installed: None,
            server,
        };
        rig.serve();
        rig
    }

    fn serve(&mut self) {
        let (post, mailbox) = mpsc::channel(MAILBOX);
        let home = self.home.path();
        let store = SqliteStore::open(&home.join("daemon.db")).unwrap();
        let store = StoreLink::start(store, Queues::Kept);
        let mut adapters = Adapters::new(post.clone(), store, Logger::from_env(Some("off")));
        let given = &mut self.installed;
        let ears = |files: Installed, (say, tell): (Say, Tell), _: Lines| {
            *given = Some(files);
            Ears {
                hearing: Box::new(Fake::start(say)),
                microphone: false,
                saying: Some(Box::new(Parrot(tell))),
            }
        };
        adapters.serve_voice(|events| {
            Voice::start((home, &self.list, Lines::new(|_| {})), ears, events)
        });
        let core = Core::new(boot(7)).with_voice(adapters.voice_found());
        let shell = tokio::spawn(async move {
            shell::run(core, mailbox, &mut adapters).await;
            adapters.flush().await;
        });
        self.shell = Some((post, shell));
    }

    /// Ends the daemon and starts it again on the same home.
    pub(crate) async fn restart(&mut self) {
        let (post, shell) = self.shell.take().unwrap();
        post.send(Mail::Input(Input::Shutdown)).await.unwrap();
        tokio::time::timeout(WITHIN, shell).await.unwrap().unwrap();
        self.serve();
    }

    /// The person at this machine.
    pub(crate) async fn client(&self) -> Client {
        let (daemon, client) = tokio::io::duplex(1 << 20);
        let over = |end| {
            let (read, write) = tokio::io::split(end);
            localixd_transport::over(read, write, 32 << 20)
        };
        let accepted = Accepted {
            lines: over(daemon),
            grant: DeviceGrant::owner(),
            came: Came::Here,
            ends_daemon: false,
            revoke: None,
            regranted: None,
            listener: false,
        };
        let (post, _) = self.shell.as_ref().unwrap();
        post.send(Mail::Open(accepted)).await.unwrap();
        Client::stdio(over(client)).await
    }

    /// The names in the daemon's `voice/`, in order.
    pub(crate) fn files(&self) -> Vec<String> {
        let entries = std::fs::read_dir(self.home.path().join("voice"));
        let names = entries.into_iter().flatten().flatten();
        let mut names: Vec<String> = names
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    pub(crate) fn file(&self, name: &str) -> Vec<u8> {
        std::fs::read(self.home.path().join("voice").join(name)).unwrap()
    }

    /// Puts other bytes in the place of a file's; none, it is deleted.
    pub(crate) fn spoil(&self, name: &str, bytes: Option<&[u8]>) {
        let file = self.home.path().join("voice").join(name);
        match bytes {
            Some(bytes) => std::fs::write(file, bytes).unwrap(),
            None => std::fs::remove_file(file).unwrap(),
        }
    }

    /// A file as what speaks reads it, which says so where it cannot; none then.
    pub(crate) async fn read(&self, name: &'static str) -> Option<Vec<u8>> {
        let files = self.installed.clone().unwrap();
        let read = tokio::task::spawn_blocking(move || {
            let read = files.open(name).and_then(Source::whole);
            read.inspect_err(|_| files.damaged(name)).ok()
        });
        read.await.unwrap()
    }

    /// What speaks says that it cannot read a file.
    pub(crate) async fn damaged(&self, name: &'static str) {
        let files = self.installed.clone().unwrap();
        let said = tokio::task::spawn_blocking(move || files.damaged(name));
        said.await.unwrap();
    }

    /// Who may enter the folder.
    #[cfg(unix)]
    pub(crate) fn mode(&self) -> u32 {
        use std::os::unix::fs::PermissionsExt as _;
        let folder = std::fs::metadata(self.home.path().join("voice")).unwrap();
        folder.permissions().mode() & 0o777
    }

    /// Waits until the folder holds these files alone: what was chosen is written after the pack is
    /// told ready.
    pub(crate) async fn holds(&self, files: &[&str]) {
        eventually(|| self.files() == files).await;
    }

    /// Waits until nothing half brought is in the folder.
    pub(crate) async fn nothing_coming(&self) {
        eventually(|| !self.files().iter().any(|name| name.starts_with('.'))).await;
    }

    /// Waits until the folder has no file `name`.
    pub(crate) async fn gone(&self, name: &str) {
        eventually(|| !self.files().iter().any(|file| file == name)).await;
    }
}

/// Waits for what the daemon does in its own time and tells nobody of.
async fn eventually(holds: impl Fn() -> bool) {
    let held = async {
        while !holds() {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(WITHIN, held).await.unwrap();
}
