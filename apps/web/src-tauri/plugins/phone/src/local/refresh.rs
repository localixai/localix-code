//! The steps that bring what a server holds up to date, taken by the one runner (`run`) like any
//! install step and told the same way: the system's own packages upgraded with apt (the person's
//! files untouched), Node.js of the newer pin unpacked over the server's (the agents npm put
//! beside it stay), an agent brought to the manifest's version or its newest, and localixd of the
//! newer pin checked to run here, then put in place on trial with the old one kept ([`trial`]).
//! Each records what the server holds now in its `versions.json` ([`held`]).

use std::io;
use std::path::Path;

use super::base;
use super::copy;
use super::guest;
use super::held;
use super::inside::Inside;
use super::manager::Manager;
use super::pins::{self, Download};
use super::plan::{Agent, Step, agent_key};
use super::run::{Teller, shell};
use super::system;
use super::trial::{self, Trial};

/// Takes one update step for server `id`.
pub(super) fn take(
    manager: &Manager,
    id: &str,
    step: Step,
    teller: &mut Teller<'_>,
) -> io::Result<()> {
    let dir = manager.shelf.dir(id);
    let root = manager.shelf.root(id);
    let pins = pins::current();
    match step {
        Step::UpdateSystem => {
            // A server copied before links were matched by both of the phone's names still
            // points some programs (unzip, perl) into the prepared system: taken back first.
            let bases = base::shelf_of(Path::new(&manager.paths.files));
            if bases.exists() {
                teller.tell(None, "Checking the system's links");
                copy::relink(&root, &bases)?;
            }
            teller.tell(None, "Reading the package lists");
            shell(manager, id, guest::UPGRADE, teller)?;
            held::change(&dir, |held| held.system = Some(pins.system.to_string()))
        }
        Step::UpdateNode => {
            let file = system::download(manager, &pins.node, teller, 0.6)?;
            // Unpacking holds only what is below the folder it is given to real folders.
            Inside::open(&root)?.make_folders("usr/local")?;
            system::unpack(&file, &root.join("usr/local"), 1, teller, 0.6)?;
            let version = pins.node.version.to_string();
            held::change(&dir, |held| held.node = Some(version))
        }
        Step::UpdateLocalixd => swap(manager, id, &pins.localixd, teller),
        Step::UpdateAgent(agent) => {
            teller.tell(None, "Updating");
            shell(manager, id, &agent.update(wanted(agent).as_deref()), teller)?;
            held::agents(&dir, &root)
        }
        _ => Ok(()),
    }
}

/// The agent's version the manifest names, when the phone holds one.
fn wanted(agent: Agent) -> Option<String> {
    let manifest = crate::update::store::manifest()?;
    manifest
        .agents
        .get(agent_key(agent))
        .map(|release| release.version.clone())
}

/// Downloads localixd of `download` (once for the phone, checked by its digest), checks that it
/// runs in the server's system, and puts it in place on trial; one that does not run is never
/// put in place, and is recorded as taken back.
fn swap(
    manager: &Manager,
    id: &str,
    download: &Download,
    teller: &mut Teller<'_>,
) -> io::Result<()> {
    let file = system::download(manager, download, teller, 0.8)?;
    let dir = manager.shelf.dir(id);
    let root = manager.shelf.root(id);
    let inside = Inside::open(&root)?;
    system::gunzip_into(&file, inside.create(trial::NEW)?)?;
    teller.tell(None, "Checking that it runs here");
    if let Err(error) = shell(manager, id, "/usr/local/bin/localixd.new --version", teller) {
        drop(inside.remove(trial::NEW));
        let why = format!("localixd {} does not run here: {error}", download.version);
        held::change(&dir, |held| {
            held.refused = Some(held::Refused {
                version: download.version.to_string(),
                why: why.clone(),
            });
        })?;
        return Err(io::Error::other(why));
    }
    let tried = Trial {
        from: held::read(&dir).localixd,
        to: download.version.to_string(),
    };
    trial::begin(&root, &dir, &tried)
}
