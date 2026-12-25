//! The build for this machine an npm package brings (a dependency of its dependency, one package
//! per platform), downloaded by the daemon and taken by npm from its cache: its bytes are counted
//! with the package's own, the registry is asked for it once and for another platform's never,
//! and one the daemon does not download is npm's to download, uncounted. As an agent added, over
//! ACP, and as an adapter installed globally. With this machine's real `node` and `npm`.

use std::collections::BTreeMap;
use std::path::Path;

use localixd::adapters::Mailbox;
use localixd::added::add;
use localixd::install::Limits;
use localixd::log::Logger;
use localixd::probes::Probes;
use localixd::progress::Progress;
use localixd::shell::Mail;
use localixd::warm::{Warm, warm_with};
use localixd_core::Input;
use localixd_registry::adapters::Adapter;
use serde_json::{Value, json};
use tokio::sync::mpsc;

use super::client::Client;
use super::npm::{Sdk, commands, environment, integrity, npm_routes, package, scratch};
use super::server::{Server, serve_with};
use super::tar::{Member, tar_gz};

const HERE: &str = "/example-sdk-here/-/example-sdk-here-1.0.0.tgz";
const ELSEWHERE: &str = "/example-sdk-elsewhere/-/example-sdk-elsewhere-1.0.0.tgz";

/// This machine, and another, as a package's `os` and `cpu` name them.
fn platforms() -> (Value, Value) {
    let os = if cfg!(target_os = "macos") {
        "darwin"
    } else {
        "linux"
    };
    let cpu = if cfg!(target_arch = "aarch64") {
        "arm64"
    } else {
        "x64"
    };
    (
        json!({ "os": [os], "cpu": [cpu] }),
        json!({ "os": ["aix"], "cpu": ["ppc64"] }),
    )
}

/// A program's tarball, of bytes that do not compress.
fn build() -> Vec<u8> {
    let mut state = 1u64;
    let program: String = (0..300_000)
        .map(|_| {
            state = state
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1);
            char::from(b'!' + u8::try_from((state >> 33) % 90).unwrap())
        })
        .collect();
    let manifest = r#"{"name":"example-sdk-here","version":"1.0.0"}"#;
    tar_gz(&[
        Member::Dir("package/"),
        Member::File("package/package.json".to_owned(), manifest, 0o644),
        Member::File("package/program".to_owned(), program.leak(), 0o755),
    ])
}

fn packument(name: &str, version: &Value) -> Vec<u8> {
    let number = version["version"].as_str().unwrap();
    json!({ "name": name, "dist-tags": { "latest": number }, "versions": { number: version } })
        .to_string()
        .into_bytes()
}

/// The agent's tarball, its build for this machine, and an npm registry serving both, one for
/// another machine, and the package between them.
struct Registry {
    agent: Vec<u8>,
    here: Vec<u8>,
    server: Server,
}

impl Registry {
    async fn new() -> Self {
        let (agent, here) = (package(true), build());
        let manifest = r#"{"name":"example-sdk","version":"1.0.0","optionalDependencies":{"example-sdk-here":"1.0.0","example-sdk-elsewhere":"1.0.0"}}"#;
        let sdk = tar_gz(&[
            Member::Dir("package/"),
            Member::File("package/package.json".to_owned(), manifest, 0o644),
        ]);
        let server = serve_with(|base| routes(base, &agent, &sdk, &here)).await;
        Self {
            agent,
            here,
            server,
        }
    }

    /// What is downloaded in all: the agent's own tarball and its build.
    fn whole(&self) -> u64 {
        (self.agent.len() + self.here.len()) as u64
    }
}

fn routes(base: &str, agent: &[u8], sdk: &[u8], here: &[u8]) -> BTreeMap<String, Vec<u8>> {
    let pinned = Sdk {
        tarball: sdk,
        pinned: sdk,
    };
    let mut routes = npm_routes(base, agent, agent, Some(&pinned));
    // The document of the one version, as npm reads it for a global install: among all of them.
    let document: Value =
        serde_json::from_slice(&routes["/@example%2fexample-acp/2.12.1"]).unwrap();
    routes.insert(
        "/@example%2fexample-acp".to_owned(),
        packument("@example/example-acp", &document),
    );
    let mut listed: Value = serde_json::from_slice(&routes["/example-sdk"]).unwrap();
    listed["versions"]["1.0.0"]["optionalDependencies"] =
        json!({ "example-sdk-here": "1.0.0", "example-sdk-elsewhere": "1.0.0" });
    routes.insert("/example-sdk".to_owned(), listed.to_string().into_bytes());
    let (this, other) = platforms();
    for (name, at, machine) in [
        ("example-sdk-here", HERE, this),
        ("example-sdk-elsewhere", ELSEWHERE, other),
    ] {
        let version = json!({ "name": name, "version": "1.0.0", "os": machine["os"], "cpu": machine["cpu"],
            "dist": { "tarball": format!("{base}{at}"), "integrity": integrity(here) } });
        routes.insert(format!("/{name}"), packument(name, &version));
        routes.insert(at.to_owned(), here.to_vec());
    }
    routes
}

/// The environment of a machine with `node`, `npm` and the agent's own command on PATH.
fn on_this_machine(folder: &Path, registry: &Registry) -> BTreeMap<String, String> {
    let bin = commands(folder, true, true);
    let path = format!("{}:/usr/bin:/bin", bin.display());
    environment(folder, &path, &registry.server.base)
}

#[tokio::test(flavor = "multi_thread")]
async fn the_build_for_this_machine_is_downloaded_once_and_counted() {
    let (folder, home) = scratch();
    let registry = Registry::new().await;
    let env = on_this_machine(folder.path(), &registry);
    let progress = Progress::none();
    add(
        &home,
        "example-acp",
        false,
        &env,
        Limits::default(),
        &progress,
    )
    .await
    .unwrap();
    let whole = registry.whole();
    assert_eq!(
        progress.downloaded().borrow().whole(),
        Some((whole, Some(whole)))
    );
    assert_eq!(
        registry.server.asked_for(HERE),
        1,
        "npm took it from its cache"
    );
    assert_eq!(registry.server.asked_for(ELSEWHERE), 0);
    let package = home.join("agents/example-acp/2.12.1/package");
    let modules = package.join("node_modules");
    assert!(modules.join("example-sdk-here/program").is_file());
    assert!(!modules.join("example-sdk-elsewhere").exists());
    let lock = std::fs::read_to_string(package.join("package-lock.json")).unwrap();
    assert!(
        lock.contains(&format!("{}{HERE}", registry.server.base)),
        "{lock}"
    );
    let left: Vec<_> = std::fs::read_dir(home.join("agents/example-acp"))
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(left, ["2.12.1"], "nothing of the download is left");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_build_the_daemon_does_not_download_is_npms_and_not_counted() {
    let (folder, home) = scratch();
    let registry = Registry::new().await;
    let env = on_this_machine(folder.path(), &registry);
    let progress = Progress::none();
    let limits = Limits {
        download: registry.here.len() as u64 - 1,
        ..Limits::default()
    };
    add(&home, "example-acp", false, &env, limits, &progress)
        .await
        .unwrap();
    assert_eq!(progress.downloaded().borrow().whole(), None);
    let modules = home.join("agents/example-acp/2.12.1/package/node_modules");
    assert!(modules.join("example-sdk-here/program").is_file());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_client_is_told_the_bytes_of_the_agent_it_adds() {
    let (folder, home) = scratch();
    localixd_conformance::owner_only(&home, 0o700).unwrap();
    let registry = Registry::new().await;
    let env = on_this_machine(folder.path(), &registry);
    let mut client = Client::start(&home, &env).await;
    let added = client
        .call("_ai.localix/harnesses/add", json!({ "id": "example-acp" }))
        .await;
    assert!(added.get("error").is_none(), "{added}");
    let told = client.install_steps("example-acp");
    let whole = json!(registry.whole());
    let counted: Vec<&Value> = (told.iter())
        .filter(|step| step.get("received").is_some())
        .collect();
    assert!(counted.iter().all(|step| step["state"] == "running"));
    let last = counted.last().unwrap();
    assert_eq!(
        (&last["received"], &last["size"]),
        (&whole, &whole),
        "{told:?}"
    );
    let ended = told.last().unwrap();
    assert_eq!(ended["state"], "done", "{ended}");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_adapters_build_is_counted_and_a_global_install_takes_it_from_the_cache() {
    let (folder, home) = scratch();
    let registry = Registry::new().await;
    let mut env = on_this_machine(folder.path(), &registry);
    let global = folder.path().join("global");
    for (name, value) in [
        ("npm_config_registry", format!("{}/", registry.server.base)),
        ("npm_config_prefix", global.display().to_string()),
    ] {
        env.insert(name.to_owned(), value);
    }
    let adapter = Adapter {
        harness: "example-acp".to_owned(),
        command: "example".to_owned(),
        package: "@example/example-acp".to_owned(),
        limits: None,
        subagents: None,
        sessions_at: None,
        bind: None,
        own: None,
        url: None,
    };
    let (mailbox, mut mail): (Mailbox, _) = mpsc::channel(256);
    let given = Warm {
        home: &home,
        env: &env,
        log: Logger::from_env(Some("off")),
        mailbox: &mailbox,
    };
    warm_with(given, false, &[adapter], &mut Probes::default()).await;
    drop(mailbox);
    let mut last = None;
    while let Some(Mail::Input(Input::Preparing(report))) = mail.recv().await {
        let step = report.steps.last().unwrap().clone();
        assert_eq!(step.error, None);
        last = step
            .size
            .map(|size| (step.received.unwrap().get(), size.get()))
            .or(last);
    }
    let here = registry.here.len() as u64;
    assert_eq!(last, Some((here, here)));
    assert_eq!(
        registry.server.asked_for(HERE),
        1,
        "npm took it from its cache"
    );
    let installed = global.join("lib/node_modules/@example/example-acp/node_modules");
    assert!(installed.join("example-sdk-here/program").is_file());
    assert!(
        !std::fs::read_dir(&home).unwrap().any(|entry| entry
            .unwrap()
            .file_name()
            .to_string_lossy()
            .starts_with(".npm-")),
        "the folder npm resolved in is gone"
    );
}
