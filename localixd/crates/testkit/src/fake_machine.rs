//! The fake world's machine: no files and no repositories, so a files or git call fails as the
//! machine failing would (the client is answered `-32603`); its facts are fixed, so a
//! `_ai.localix/machine/info` is answered the same in every run of a seed. Its harnesses are
//! installed by their absolute paths (so their folders are followed), and a check of them finds
//! one more since the boot: `found`, its sessions in a folder of its own. The daemon on it serves
//! one client on its stdio with its log on its error output, as `acp --embedded` does.

use localixd_contracts::ext::daemon::{DaemonProgram, DaemonStore, ProgramPlace};
use localixd_contracts::ext::harnesses::{HarnessSource, HarnessStateKind, HarnessSummary};
use localixd_contracts::ext::machine::MachineName;
use localixd_contracts::frame::AskId;
use localixd_contracts::ids::HarnessId;
use localixd_contracts::wire::Count;
use localixd_core::{
    AskFailure, DaemonFacts, FilesFailure, FolderRead, GitAnswer, GitFailure, HarnessEntry, Input,
    Launch, LogTail, MachineFacts, Print, ProjectRead, ReadAnswer, ReadCall,
};

/// A files call's answer: the fake machine has no files.
pub(crate) fn files(ask: AskId) -> Input {
    let failed = FilesFailure::Failed("the simulation has no files".to_owned());
    Input::Read(ask, ReadAnswer::Files(Err(failed)))
}

/// A git call's answer: the fake machine has no repositories.
pub(crate) fn git(ask: AskId) -> Input {
    let failed = GitFailure::Failed("the simulation has no repositories".to_owned());
    Input::Git(ask, GitAnswer::Ended(Err(failed)))
}

/// The machine's facts; none when its name does not parse (it does).
pub(crate) fn facts(ask: AskId) -> Option<Input> {
    let name = MachineName::try_from("Simulated".to_owned()).ok()?;
    let facts = MachineFacts {
        os: "linux".to_owned(),
        os_name: None,
        kernel: "6.8.0".to_owned(),
        arch: "x64".to_owned(),
        name,
        hostname: "simulated".to_owned(),
        cpus: Count::constant::<4>(),
        memory: Count::constant::<{ 16 * 1024 * 1024 * 1024 }>(),
        home: Some("/home/sim".to_owned()),
    };
    Some(Input::Read(ask, ReadAnswer::Machine(Some(Box::new(facts)))))
}

/// The daemon's facts: fixed, as the machine's are.
pub(crate) fn daemon(ask: AskId) -> Input {
    let facts = DaemonFacts {
        pid: Count::constant::<4242>(),
        folder: "/fake/home/.localixd".to_owned(),
        log_file: None,
        socket: None,
        tcp: None,
        store: DaemonStore {
            path: "/fake/home/.localixd/daemon.db".to_owned(),
            format: Count::constant::<1>(),
            bytes: Count::constant::<4096>(),
        },
        link: None,
        program: DaemonProgram {
            path: "/fake/bin/localixd".to_owned(),
            place: ProgramPlace::Elsewhere.into(),
        },
    };
    Input::Read(ask, ReadAnswer::Daemon(Ok(Box::new(facts))))
}

/// The daemon's log: on its error output, so no file and no lines.
pub(crate) fn log(ask: AskId) -> Input {
    let tail = LogTail {
        file: None,
        entries: Vec::new(),
    };
    Input::Read(ask, ReadAnswer::Log(Ok(tail)))
}

/// The boot's harnesses as installed here: each command at `/fake/bin/<argv0>`.
#[must_use]
pub(crate) fn installed(mut harnesses: Vec<HarnessEntry>) -> Vec<HarnessEntry> {
    for entry in &mut harnesses {
        let command = entry.launch.as_ref().and_then(|launch| launch.argv.first());
        entry.checked.command = command.map(|command| format!("/fake/bin/{command}"));
    }
    harnesses
}

/// A check of the harnesses: the boot's, and `found`, installed since in a folder of its own.
pub(crate) fn harnesses(ask: AskId) -> Input {
    let mut found = installed(crate::boot(0).harnesses);
    if let Ok(id) = HarnessId::try_from("found".to_owned()) {
        found.push(HarnessEntry {
            summary: HarnessSummary {
                id,
                name: "Found".to_owned(),
                description: None,
                icon: None,
                state: HarnessStateKind::Ready.into(),
                source: Some(HarnessSource::Detected.into()),
            },
            launch: Some(Launch {
                argv: vec!["fake-agent".to_owned()],
                env: std::collections::BTreeMap::new(),
            }),
            sessions_dir: Some("/sessions/found".to_owned()),
            checked: localixd_core::Checked {
                command: Some("/fake/found/bin/fake-agent".to_owned()),
                ..localixd_core::Checked::default()
            },
        });
    }
    Input::Read(ask, ReadAnswer::Harnesses(Ok(found)))
}

/// A change of the harnesses on the simulation's machine: it reaches no registry, so the change
/// fails as an offline one does.
pub(crate) fn change(ask: AskId) -> Input {
    let failed =
        localixd_core::ChangeFailure::Failed("the simulation reaches no registry".to_owned());
    Input::Read(ask, ReadAnswer::HarnessChanged(Err(failed)))
}

/// The registry's agents on the simulation's machine: it reaches no registry.
pub(crate) fn registry(ask: AskId) -> Input {
    let why = "the simulation reaches no registry".to_owned();
    Input::Read(ask, ReadAnswer::RegistryAgents(Err(why)))
}

/// A read of the fake machine, answered as the simulation's machine would; `prints` are the
/// session files the simulation wrote, by path. None only when the machine's facts cannot be made
/// (they can).
pub(crate) fn read(
    ask: AskId,
    call: ReadCall,
    prints: &std::collections::BTreeMap<String, Print>,
) -> Option<Input> {
    let answer = match call {
        // Every folder of the fake machine is one, by the path it was named by.
        ReadCall::Folder(path) => ReadAnswer::Folder(FolderRead::Real(path)),
        ReadCall::Print(path) => ReadAnswer::Print(prints.get(&path).copied()),
        // The first file under the root whose name holds the id, as the machine's walk finds it.
        ReadCall::Find(asked) => ReadAnswer::Found(
            prints
                .iter()
                .find(|(path, _)| {
                    path.starts_with(&format!("{}/", asked.root))
                        && path
                            .rsplit('/')
                            .next()
                            .is_some_and(|name| name.contains(&asked.name))
                })
                .map(|(path, print)| localixd_core::Found {
                    path: path.clone(),
                    print: *print,
                }),
        ),
        // A project is the folder named, with no repository, never the home.
        ReadCall::Project(path) => ReadAnswer::Project(ProjectRead::Root {
            path,
            repo: false,
            kind: localixd_core::RootKind::Folder,
        }),
        // No files and no repositories: each call fails as the machine failing would; the
        // machine's and the daemon's facts are fixed.
        ReadCall::Files(_) => return Some(files(ask)),
        ReadCall::Machine => return facts(ask),
        ReadCall::Daemon => return Some(daemon(ask)),
        ReadCall::Log(_) => return Some(log(ask)),
        ReadCall::Harnesses { .. } => return Some(harnesses(ask)),
        // No registry is reached: a change fails as an offline one would, and the registry
        // cannot be read.
        ReadCall::HarnessChange(_) => return Some(change(ask)),
        ReadCall::RegistryAgents => return Some(registry(ask)),
        // No harness's program runs: an ask fails as one that could not start.
        ReadCall::Ask(_) => {
            ReadAnswer::Asked(Err(AskFailure::NotStarted("no such program".to_owned())))
        }
        // No process has a parent the machine would say: each is its own chain.
        ReadCall::Lineage(pid) => ReadAnswer::Lineage(vec![pid]),
    };
    Some(Input::Read(ask, answer))
}
