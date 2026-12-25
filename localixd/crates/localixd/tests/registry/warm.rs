//! The warm-up over real files: a fresh home keeps the registry at once; the adapter of an agent
//! on PATH is installed with npm, globally, else into the daemon's own folder, then found by
//! detection as the registry's entry, and upgraded once the registry lists a newer one; with no
//! npm, a Node.js of the daemon's own is installed first, checked against its sums. Every step is
//! reported to the core as it moves, and a warm-up with nothing to do reports nothing.

use std::collections::BTreeMap;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};

use localixd::adapters::Mailbox;
use localixd::log::Logger;
use localixd::probes::Probes;
use localixd::shell::Mail;
use localixd::warm::{Warm, warm_with};
use localixd_contracts::ext::harnesses::{HarnessesPreparing, PreparingState};
use localixd_core::Input;
use localixd_registry::adapters::Adapter;
use serde_json::json;
use tokio::sync::mpsc;

use super::server::serve;
use super::tar::{Member, sha256, tar_gz};

#[path = "warm_ends.rs"]
mod ends;

/// An npm that installs a package globally as npm lays one out: under `--prefix`, else
/// `npm_config_prefix`; it fails where it cannot write. It says each spec it was asked. Asked only
/// to resolve one, it writes no lock: nothing is then downloaded ahead of it.
const FAKE_NPM: &str = r#"#!/bin/sh
case " $* " in *" --package-lock-only "*) exit 0 ;; esac
prefix="$npm_config_prefix"
for arg in "$@"; do
  case "$arg" in --prefix=*) prefix="${arg#--prefix=}" ;; esac
  spec="$arg"
done
name="${spec%@*}"
version="${spec##*@}"
package="$prefix/lib/node_modules/$name"
mkdir -p "$package/bin" "$prefix/bin" 2>/dev/null || { echo "EACCES: $prefix" >&2; exit 1; }
printf '#!/usr/bin/env node\n' > "$package/bin/run.js"
printf '{"name":"%s","version":"%s","bin":{"example-acp":"bin/run.js"}}' "$name" "$version" > "$package/package.json"
ln -sf "../lib/node_modules/$name/bin/run.js" "$prefix/bin/example-acp"
echo "$spec" >> "$prefix/asked"
"#;

fn executable(path: &Path, text: &str) {
    std::fs::write(path, text).unwrap();
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
}

struct Machine {
    home: PathBuf,
    env: BTreeMap<String, String>,
    registry: PathBuf,
    global: PathBuf,
    bin: PathBuf,
}

impl Machine {
    /// A home, the registry in a file of the test's own listing the adapter at `version`, on
    /// PATH the agent's own command, npm's global folder's commands and the fake npm.
    fn new(root: &Path, version: &str) -> Self {
        let home = root.join("home");
        std::fs::create_dir(&home).unwrap();
        let bin = root.join("bin");
        std::fs::create_dir(&bin).unwrap();
        executable(&bin.join("example"), "#!/bin/sh\n");
        executable(&bin.join("npm"), FAKE_NPM);
        let global = root.join("global");
        let path = format!(
            "{}:{}:/usr/bin:/bin",
            global.join("bin").display(),
            bin.display()
        );
        let registry = root.join("registry.json");
        let mut env: BTreeMap<String, String> = [
            (
                "LOCALIXD_REGISTRY_URL".to_owned(),
                format!("file://{}", registry.display()),
            ),
            ("PATH".to_owned(), path),
            ("npm_config_prefix".to_owned(), global.display().to_string()),
        ]
        .into();
        localixd::node::widen(&mut env, &home);
        let machine = Self {
            home,
            env,
            registry,
            global,
            bin,
        };
        machine.list(version);
        machine
    }

    fn list(&self, version: &str) {
        self.list_with(version, &json!({}));
    }

    /// The registry listing the adapter at `version`, with `more` of its entry's fields.
    fn list_with(&self, version: &str, more: &serde_json::Value) {
        let mut entry = json!({
            "id": "example-acp", "name": "Example", "version": version, "description": "An adapter for the tests",
            "distribution": { "npx": { "package": format!("@example/agent@{version}") } },
        });
        if let (Some(entry), Some(more)) = (entry.as_object_mut(), more.as_object()) {
            entry.extend(more.clone());
        }
        let listed = json!({ "version": "1.0.0", "agents": [entry] });
        std::fs::write(&self.registry, listed.to_string()).unwrap();
    }

    fn asked(&self) -> String {
        std::fs::read_to_string(self.global.join("asked")).unwrap_or_default()
    }

    /// One warm-up: what it reported, each report as `<kind> <state>` per step, with why a failed
    /// one failed, and `done`.
    async fn warm(&self, network: bool, probes: &mut Probes) -> Vec<String> {
        let (mailbox, mut mail): (Mailbox, _) = mpsc::channel(64);
        let given = Warm {
            home: &self.home,
            env: &self.env,
            log: Logger::from_env(Some("off")),
            mailbox: &mailbox,
        };
        warm_with(given, network, &[adapter()], probes).await;
        drop(mailbox);
        let mut reports = Vec::new();
        while let Some(Mail::Input(Input::Preparing(report))) = mail.recv().await {
            reports.push(said(&report));
        }
        reports
    }

    /// One warm-up: whether it gives the harnesses it read, for the check it is part of to use.
    async fn gives(&self, network: bool, probes: &mut Probes) -> bool {
        let (mailbox, _mail): (Mailbox, _) = mpsc::channel(64);
        let given = Warm {
            home: &self.home,
            env: &self.env,
            log: Logger::from_env(Some("off")),
            mailbox: &mailbox,
        };
        let warmed = warm_with(given, network, &[adapter()], probes).await;
        warmed.is_some()
    }

    async fn found(&self) -> Vec<String> {
        let harnesses = localixd::boot::harnesses(&self.home, &self.env)
            .await
            .unwrap();
        (harnesses.resolved.iter())
            .map(|harness| harness.info.id.as_str().to_owned())
            .collect()
    }
}

fn said(report: &HarnessesPreparing) -> String {
    let state = |state: PreparingState| match state {
        PreparingState::Waiting => "waiting",
        PreparingState::Running => "running",
        PreparingState::Done => "done",
        PreparingState::Failed => "failed",
    };
    let steps: Vec<String> = (report.steps.iter())
        .map(|step| {
            let (kind, now) = (step.kind.get().unwrap(), step.state.get().unwrap());
            let step_now = format!("{kind:?} {}", state(now)).to_lowercase();
            (step.error.as_ref()).map_or(step_now.clone(), |why| format!("{step_now}: {why}"))
        })
        .collect();
    format!(
        "{}{}",
        steps.join(", "),
        if report.done { " | done" } else { "" }
    )
}

fn adapter() -> Adapter {
    Adapter {
        harness: "example-acp".to_owned(),
        command: "example".to_owned(),
        package: "@example/agent".to_owned(),
        limits: None,
        subagents: None,
        sessions_at: None,
        bind: None,
        own: None,
        url: None,
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_fresh_home_installs_the_adapter_and_says_each_step() {
    let root = tempfile::tempdir().unwrap();
    let machine = Machine::new(root.path(), "1.2.3");
    let mut probes = Probes::default();
    assert_eq!(machine.found().await, Vec::<String>::new());
    assert_eq!(
        machine.warm(false, &mut probes).await,
        [
            "registry running",
            "registry done",
            "registry done, adapter running",
            "registry done, adapter done",
            "registry done, adapter done | done",
        ]
    );
    assert!(machine.home.join("registry.cache.json").is_file());
    assert_eq!(
        machine.asked(),
        "@example/agent@1.2.3\n",
        "the registry's version"
    );
    assert_eq!(machine.found().await, ["example-acp"]);
    assert_eq!(
        machine.warm(false, &mut probes).await,
        Vec::<String>::new(),
        "nothing to do"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn an_adapter_behind_the_registry_is_upgraded() {
    let root = tempfile::tempdir().unwrap();
    let machine = Machine::new(root.path(), "1.2.3");
    let mut probes = Probes::default();
    drop(machine.warm(false, &mut probes).await);
    machine.list("1.3.0");
    assert_eq!(
        machine.warm(true, &mut probes).await,
        ["adapter running", "adapter done", "adapter done | done"],
        "a later fetch is no step of its own"
    );
    assert_eq!(
        machine.asked(),
        "@example/agent@1.2.3\n@example/agent@1.3.0\n"
    );
    assert_eq!(machine.warm(true, &mut probes).await, Vec::<String>::new());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_global_folder_that_cannot_be_written_takes_the_daemons_own() {
    let root = tempfile::tempdir().unwrap();
    let machine = Machine::new(root.path(), "1.2.3");
    std::fs::create_dir(&machine.global).unwrap();
    std::fs::set_permissions(&machine.global, std::fs::Permissions::from_mode(0o555)).unwrap();
    drop(machine.warm(false, &mut Probes::default()).await);
    assert!(machine.home.join("npm/bin/example-acp").exists());
    assert_eq!(machine.found().await, ["example-acp"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn nothing_is_installed_or_said_for_an_agent_not_on_path() {
    let root = tempfile::tempdir().unwrap();
    let machine = Machine::new(root.path(), "1.2.3");
    std::fs::remove_file(machine.bin.join("example")).unwrap();
    let mut probes = Probes::default();
    drop(machine.warm(false, &mut probes).await);
    assert_eq!(machine.asked(), "");
    assert_eq!(machine.warm(false, &mut probes).await, Vec::<String>::new());
}

#[tokio::test(flavor = "multi_thread")]
async fn with_no_npm_a_nodejs_of_its_own_is_installed_first() {
    let root = tempfile::tempdir().unwrap();
    let mut machine = Machine::new(root.path(), "1.2.3");
    std::fs::remove_file(machine.bin.join("npm")).unwrap();
    let platform = localixd::platform::this_platform().unwrap();
    let system = localixd_registry::node::system(platform).unwrap();
    let folder = format!("node-v26.1.0-{system}");
    let archive = tar_gz(&[
        Member::File(format!("{folder}/bin/node"), "#!/bin/sh\n", 0o755),
        Member::File(format!("{folder}/bin/npm"), FAKE_NPM, 0o755),
    ]);
    let sums = format!("{}  {folder}.tar.gz\n", sha256(&archive));
    let index =
        json!([{ "version": "v27.0.0", "lts": false }, { "version": "v26.1.0", "lts": "Next" }]);
    let server = serve(
        [
            ("/index.json".to_owned(), index.to_string().into_bytes()),
            ("/v26.1.0/SHASUMS256.txt".to_owned(), sums.into_bytes()),
            (format!("/v26.1.0/{folder}.tar.gz"), archive),
        ]
        .into(),
    )
    .await;
    machine
        .env
        .insert("LOCALIXD_NODE_DIST".to_owned(), server.base.clone());
    let reports = machine.warm(false, &mut Probes::default()).await;
    assert_eq!(
        reports.last().map(String::as_str),
        Some("registry done, runtime done, adapter done | done")
    );
    assert!(machine.home.join("node/bin/npm").exists(), "linked");
    assert_eq!(machine.asked(), "@example/agent@1.2.3\n");
}

#[tokio::test(flavor = "multi_thread")]
async fn an_icon_that_cannot_be_kept_costs_the_icon_not_the_agent() {
    let root = tempfile::tempdir().unwrap();
    let machine = Machine::new(root.path(), "1.2.3");
    machine.list_with("1.2.3", &json!({ "icon": "http://127.0.0.1:9/icon.svg" }));
    let reports = machine.warm(false, &mut Probes::default()).await;
    assert_eq!(
        reports.last().map(String::as_str),
        Some("registry done, adapter done | done")
    );
    assert_eq!(machine.found().await, ["example-acp"]);
    let cache = localixd::registry::read_cache(&machine.home).unwrap();
    assert!(cache.icons.is_empty(), "an icon off https is not kept");
}
