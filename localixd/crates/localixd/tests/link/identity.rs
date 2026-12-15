//! Which machine a client speaks to (`ai.localix/daemon.machine`, P0.4.2): the device id of the
//! machine's key, the same to a client on the machine and to a browser through the relay, the
//! same after its daemon starts again, and another on another machine; so two projects of one
//! name on two machines are told apart by `(machine, projectId)`.

use crate::members;
use crate::rig::Rig;
use localixd_conformance::serve::{self, Acp};
use localixd_conformance::{Failure, Home, Outcome, ensure};
use serde_json::{Value, json};

/// The machine an `initialize` answer names.
fn machine_of(initialized: &Value) -> Value {
    initialized["result"]["_meta"]["ai.localix/daemon"]["machine"].clone()
}

/// A task in a folder `app` of `home`, made by `client`: its project's id.
fn project_in(client: &mut Acp, home: &Home) -> Result<Value, Failure> {
    let app = home.work().join("app");
    std::fs::create_dir_all(&app).map_err(|error| Failure(format!("app: {error}")))?;
    let made = json!({ "operationId": "i-1", "root": app.display().to_string(), "title": "App" });
    let answer = client.request("_ai.localix/work/create", &made)?;
    let project = answer["result"]["work"]["projectId"].clone();
    ensure(project.is_string(), || format!("work/create: {answer}"))?;
    Ok(project)
}

pub(crate) fn link_machine_named_alike_on_the_machine_and_through_the_relay(
    rig: &mut Rig,
) -> Outcome {
    let (_browser, web) = rig.paired()?;
    let mut local = members::client(rig)?;
    let here = machine_of(local.initialized());
    let device = members::device_of(rig, &rig.home)?;
    ensure(here == json!(device), || {
        format!("on the machine: {here}, its key: {device}")
    })?;
    ensure(machine_of(&web.initialized) == here, || {
        format!("through the relay: {}", web.initialized)
    })?;
    let first = project_in(&mut local, &rig.home)?;

    // Another machine with a project of the same name: another machine id, so another pair.
    let other = Home::new();
    let serving = rig.serve_in(&other)?;
    let mut there = Acp::start(rig.binary(), &other, &["acp"])?;
    let elsewhere = machine_of(there.initialized());
    ensure(elsewhere.is_string() && elsewhere != here, || {
        format!("two machines, one id: {here} and {elsewhere}")
    })?;
    let second = project_in(&mut there, &other)?;
    ensure((&here, &first) != (&elsewhere, &second), || {
        "one pair".to_owned()
    })?;

    // Its daemon started again keeps its key, so its id.
    drop(there);
    drop(serving);
    let _again = rig.serve_in(&other)?;
    let back = Acp::start(rig.binary(), &other, &["acp"])?;
    ensure(machine_of(back.initialized()) == elsewhere, || {
        format!("after a restart: {}", back.initialized())
    })?;
    let stated = serve::run(rig.binary(), &other, &["identity"])?;
    ensure(
        stated.stdout.contains(elsewhere.as_str().unwrap_or("-")),
        || format!("identity: {stated:?}"),
    )
}
