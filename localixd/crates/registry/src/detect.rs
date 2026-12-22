//! Harnesses already installed on this machine, found from the registry's own data: for each entry,
//! a command on PATH that is that agent (`detect_package`, `detect_binary`), run with the
//! registry's arguments, unless it is a general program that would run whatever they name, or one
//! of the system's own (`general`). Nothing is downloaded and no process is started; no agent is
//! named here.
//!
//! Detection is a function of the reads answered so far ([`detect`]): it gives the harnesses
//! found, or the reads it still needs, all of them at once, so a read that never answers costs
//! only the entries that wait on it. [`detect_with`] drives it over any way of answering a read.

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::ids::HarnessId;
use localixd_harness::definition::HarnessDefinition;

use crate::definition::{base, definition};
use crate::detect_binary::binary_command;
use crate::detect_package::{PackageCommand, npx_command, package_index, uvx_command};
use crate::entry::{Entry, Env, Platform};
use crate::extra::Vouched;
use crate::general::General;
use crate::look::{FileEntry, FileStat, Look, Pending, Read, Snapshot};
use crate::names::{npm_name, pypi_name};
use crate::path_index::{PathCommand, by_name, path_commands};

/// What detection looks at: PATH as the daemon would start a harness with it, and where not to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DetectMachine {
    /// The daemon's `PATH`.
    pub path: Option<String>,
    /// This machine's platform.
    pub platform: Option<Platform>,
    /// The daemon's home (its real path too, when it differs): builds `harness add` put there.
    pub excluded: Vec<String>,
    /// The extensions a file runs by as a program on this machine, as its system reads them
    /// (Windows' `PATHEXT`: `exe`, `cmd`…), in order; empty where a program is one by its mode.
    /// A name is looked for by its stem there, and a file of any other extension is no command.
    pub programs: Vec<String>,
}

/// How a found harness was recognised.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum How {
    /// A package npx would run.
    Npx,
    /// A package uvx would run.
    Uvx,
    /// A registry build.
    Binary,
}

/// A harness found here: its definition and how it was recognised.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Detected {
    /// The harness: the command where it was found, the registry's args and env (less the
    /// variables that make a program load code), and that
    /// command as a requirement, so a later check says `missing` once it is gone.
    pub definition: HarnessDefinition,
    /// How it was found.
    pub how: How,
}

/// Where a detection stands.
#[derive(Debug, Clone, PartialEq, Eq)]
#[must_use]
pub enum Detection {
    /// Every read was answered: the harnesses found, in the registry's order.
    Found(Vec<Detected>),
    /// These reads are needed before anything more can be said.
    Needs(BTreeSet<Read>),
}

struct Index<'c> {
    commands: &'c [PathCommand],
    packages: BTreeMap<String, Vec<PackageCommand<'c>>>,
    names: BTreeMap<&'c str, Vec<&'c PathCommand>>,
    /// The daemon's own entries' commands, whose builds are found by name alone.
    vouched: Vouched,
    /// The programs never taken as an agent, and the variables never passed to one.
    general: General,
}

/// The definition of a found agent: the command where it was found (a link stays a link, so an
/// update behind it is what runs), the registry's args, its env as [`General::passed`] leaves it,
/// and that command required.
fn definition_of(
    entry: &Entry,
    (command, windows): (&PathCommand, bool),
    (args, env): (Option<&Vec<String>>, Option<&Env>),
    general: &General,
) -> Option<HarnessDefinition> {
    let path = native(&command.path, windows);
    let mut launch = vec![path.clone()];
    launch.extend(args.into_iter().flatten().cloned());
    let env = env.map(|env| general.passed(env));
    definition(base(entry, env.as_ref()), &launch, Some(&path)).ok()
}

/// `path` as the machine writes it: detection works with `/`, a Windows command is named with `\`.
fn native(path: &str, windows: bool) -> String {
    if windows {
        path.replace('/', "\\")
    } else {
        path.to_owned()
    }
}

fn detect_one(
    entry: &Entry,
    index: &Index<'_>,
    machine: &DetectMachine,
    look: &mut Look<'_>,
) -> Result<Option<Detected>, Pending> {
    let found = |command: &PathCommand, args, env, how| {
        let windows = machine.platform.is_some_and(Platform::windows);
        definition_of(entry, (command, windows), (args, env), &index.general)
            .map(|definition| Detected { definition, how })
    };
    let system = (machine.platform, machine.programs.as_slice());
    let general = |found, look: &mut Look<'_>| index.general.is(found, system, look);
    let distribution = &entry.distribution;
    if let Some(npx) = &distribution.npx
        && let Some(name) = npm_name(&npx.package)
        && let Some(command) = npx_command(name, &index.packages, look)?
        && !general((command, Some(name)), look)?
    {
        return Ok(found(
            command,
            npx.args.as_ref(),
            npx.env.as_ref(),
            How::Npx,
        ));
    }
    if let Some(uvx) = &distribution.uvx
        && let Some(command) = uvx_command(&uvx.package, index.commands, look)?
        && !general((command, Some(pypi_name(&uvx.package))), look)?
    {
        return Ok(found(
            command,
            uvx.args.as_ref(),
            uvx.env.as_ref(),
            How::Uvx,
        ));
    }
    let Some(target) = entry.binary_for(machine.platform) else {
        return Ok(None);
    };
    let names = &index.names;
    let cmd = (target.cmd.as_str(), machine.programs.as_slice());
    let vouched = index.vouched.names(&entry.id, cmd);
    let Some(command) = binary_command(cmd, vouched, names, &machine.excluded, look)? else {
        return Ok(None);
    };
    if general((command, None), look)? {
        return Ok(None);
    }
    Ok(found(
        command,
        target.args.as_ref(),
        target.env.as_ref(),
        How::Binary,
    ))
}

/// Two entries that would run the very same argv are one harness: the one with the first id (in
/// code-point order) is kept, so which one is shown does not depend on the registry's order.
fn once_per_launch(found: Vec<Detected>) -> Vec<Detected> {
    let mut kept: BTreeMap<Vec<String>, usize> = BTreeMap::new();
    for (at, harness) in found.iter().enumerate() {
        let key = argv_of(&harness.definition);
        let first = kept.entry(key).or_insert(at);
        if harness.definition.id.as_str() < found[*first].definition.id.as_str() {
            *first = at;
        }
    }
    let chosen: BTreeSet<usize> = kept.into_values().collect();
    found
        .into_iter()
        .enumerate()
        .filter_map(|(at, harness)| chosen.contains(&at).then_some(harness))
        .collect()
}

fn argv_of(definition: &HarnessDefinition) -> Vec<String> {
    definition
        .argv
        .args()
        .iter()
        .map(|arg| arg.as_str().to_owned())
        .collect()
}

/// Every registry entry installed here, in the registry's order, over the reads answered so far;
/// or every read still needed. An entry whose id is not a harness id, or whose data makes no
/// valid definition here, is not found.
pub fn detect(entries: &[Entry], machine: &DetectMachine, snapshot: &Snapshot) -> Detection {
    let mut look = Look::new(snapshot);
    let windows = machine.platform.is_some_and(Platform::windows);
    let separator = if windows { ';' } else { ':' };
    let path = machine.path.as_deref().map(|path| {
        // Detection works with `/` on every system; Windows takes either.
        if windows {
            path.replace('\\', "/")
        } else {
            path.to_owned()
        }
    });
    let Ok(commands) = path_commands(path.as_deref(), (separator, &machine.programs), &mut look)
    else {
        return Detection::Needs(look.into_wanted());
    };
    let Ok(packages) = package_index(&commands, &mut look) else {
        return Detection::Needs(look.into_wanted());
    };
    let index = Index {
        commands: &commands,
        packages,
        names: by_name(&commands),
        vouched: Vouched::read(&machine.programs),
        general: General::built_in(),
    };
    let mut found = Vec::new();
    for entry in entries {
        if HarnessId::try_from(entry.id.clone()).is_err() {
            continue;
        }
        if let Ok(Some(harness)) = detect_one(entry, &index, machine, &mut look) {
            found.push(harness);
        }
    }
    if look.complete() {
        Detection::Found(once_per_launch(found))
    } else {
        Detection::Needs(look.into_wanted())
    }
}

/// One read's answer, as [`detect_with`] is given it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Answer {
    /// A folder's entries.
    List(Vec<FileEntry>),
    /// Where a path leads.
    Real(Option<String>),
    /// What is at a path.
    Stat(Option<FileStat>),
    /// A file's first bytes.
    Head(Option<String>),
}

impl Snapshot {
    /// `read` answered with `answer`; one of another kind is taken as unreadable.
    pub fn answer(&mut self, read: &Read, answer: Answer) {
        match (read, answer) {
            (Read::List(dir), Answer::List(entries)) => self.listed(dir, entries),
            (Read::Real(path), Answer::Real(to)) => self.realed(path, to),
            (Read::Stat(path), Answer::Stat(stat)) => self.stated(path, stat),
            (Read::Head(path, limit), Answer::Head(text)) => self.headed(path, *limit, text),
            (
                Read::List(_) | Read::Real(_) | Read::Stat(_) | Read::Head(..),
                Answer::List(_) | Answer::Real(_) | Answer::Stat(_) | Answer::Head(_),
            ) => self.unreadable(read),
        }
    }
}

/// [`detect`] run to its end, each read answered by `answer` (a test's tree, a recorded
/// snapshot): a round asks every read it needs, until nothing more is needed.
pub fn detect_with(
    entries: &[Entry],
    machine: &DetectMachine,
    mut answer: impl FnMut(&Read) -> Answer,
) -> Vec<Detected> {
    let mut snapshot = Snapshot::new();
    loop {
        match detect(entries, machine, &snapshot) {
            Detection::Found(found) => return found,
            Detection::Needs(reads) => {
                for read in &reads {
                    let answered = answer(read);
                    snapshot.answer(read, answered);
                }
            }
        }
    }
}
