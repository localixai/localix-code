//! An added registry harness (`harnesses.installed.json`) kept current by `warm`: once the
//! registry lists a newer build, `warm` verifies its digest, updates `harnesses.installed.json`,
//! keeps the previous version folder beside the new one while any session from it may still run,
//! prunes older versions on the next upgrade, and reports nothing when already at the registry's
//! version.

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
use localixd_contracts::ext::harnesses::{HarnessesPreparing, PreparingState};
use localixd_core::Input;
use serde_json::json;
use tokio::sync::mpsc;

use super::npm::{commands, integrity, package};
use super::server::serve_with;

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
            format!("{kind:?} {}", state(now)).to_lowercase()
        })
        .collect();
    format!(
        "{}{}",
        steps.join(", "),
        if report.done { " | done" } else { "" }
    )
}

fn write_registry(path: &Path, version: &str) {
    let listed = json!({
        "version": "1.0.0",
        "agents": [{
            "id": "added-agent",
            "name": "Added Agent",
            "version": version,
            "description": "An added agent from the registry",
            "distribution": {
                "npx": { "package": format!("@example/added-agent@{version}") }
            }
        }]
    });
    std::fs::write(path, listed.to_string()).unwrap();
}

fn version_routes(base: &str, tarball: &[u8], versions: &[&str]) -> BTreeMap<String, Vec<u8>> {
    let mut routes = BTreeMap::new();
    let digest = integrity(tarball);
    for version in versions {
        let tgz = format!("/@example/added-agent/-/added-agent-{version}.tgz");
        let doc = json!({
            "name": "@example/added-agent",
            "version": version,
            "bin": { "added-agent": "dist/index.js" },
            "dist": { "tarball": format!("{base}{tgz}"), "integrity": digest },
        });
        routes.insert(tgz, tarball.to_vec());
        routes.insert(
            format!("/@example%2fadded-agent/{version}"),
            doc.to_string().into_bytes(),
        );
    }
    routes
}

async fn run_warm(home: &Path, env: &BTreeMap<String, String>, network: bool) -> Vec<String> {
    let (mailbox, mut mail): (Mailbox, _) = mpsc::channel(64);
    let given = Warm {
        home,
        env,
        log: Logger::from_env(Some("off")),
        mailbox: &mailbox,
    };
    warm_with(given, network, &[], &mut Probes::default()).await;
    drop(mailbox);
    let mut reports = Vec::new();
    while let Some(Mail::Input(Input::Preparing(report))) = mail.recv().await {
        reports.push(said(&report));
    }
    // A step is told again as its bytes move; here only where it stands counts.
    reports.dedup();
    reports
}

#[tokio::test(flavor = "multi_thread")]
async fn warm_upgrades_an_added_registry_harness_and_keeps_only_the_prior_build() {
    let root = tempfile::tempdir().unwrap();
    let home = root.path().join("home");
    std::fs::create_dir(&home).unwrap();
    let bin = commands(root.path(), true, false);
    let tarball = package(false);
    let server =
        serve_with(|base| version_routes(base, &tarball, &["1.0.0", "1.1.0", "1.2.0"])).await;
    let registry = root.path().join("registry.json");
    write_registry(&registry, "1.0.0");
    let env: BTreeMap<String, String> = [
        (
            "LOCALIXD_REGISTRY_URL".to_owned(),
            format!("file://{}", registry.display()),
        ),
        ("LOCALIXD_NPM_REGISTRY".to_owned(), server.base),
        (
            "PATH".to_owned(),
            format!("{}:/usr/bin:/bin", bin.display()),
        ),
    ]
    .into();

    add(
        &home,
        "added-agent",
        false,
        &env,
        Limits::default(),
        &Progress::none(),
    )
    .await
    .unwrap();
    assert_eq!(run_warm(&home, &env, true).await, Vec::<String>::new());

    write_registry(&registry, "1.1.0");
    assert_eq!(
        run_warm(&home, &env, true).await,
        ["install running", "install done", "install done | done"]
    );
    let installed = std::fs::read_to_string(home.join("harnesses.installed.json")).unwrap();
    assert!(installed.contains("agents/added-agent/1.1.0/package/dist/index.js"));
    assert!(home.join("agents/added-agent/1.0.0").is_dir());
    assert!(home.join("agents/added-agent/1.1.0").is_dir());
    assert_eq!(run_warm(&home, &env, true).await, Vec::<String>::new());

    write_registry(&registry, "1.2.0");
    assert_eq!(
        run_warm(&home, &env, true).await,
        ["install running", "install done", "install done | done"]
    );
    assert!(!home.join("agents/added-agent/1.0.0").exists());
    assert!(home.join("agents/added-agent/1.1.0").is_dir());
    assert!(home.join("agents/added-agent/1.2.0").is_dir());
}
