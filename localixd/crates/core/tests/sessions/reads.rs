//! What the sessions' rig reads of its machine, answered at once: a folder is a folder and a
//! project's root by the path it was named by, a print as the rig holds it, and a session's file
//! found by the id its name holds under the root asked.

use localixd_core::{FolderRead, Found, ProjectRead, ReadAnswer, ReadCall, RootKind};

use super::Rig;

impl Rig {
    /// What the rig's machine reads: a folder is a folder and a project's root by the path it was
    /// named by, a print as the rig holds it; it reads no other files, git or machine.
    pub(super) fn read(&mut self, call: ReadCall) -> Option<ReadAnswer> {
        match call {
            ReadCall::Folder(path) => Some(ReadAnswer::Folder(FolderRead::Real(path))),
            ReadCall::Project(path) => Some(ReadAnswer::Project(ProjectRead::Root {
                path,
                repo: false,
                kind: RootKind::Folder,
            })),
            ReadCall::Print(path) => {
                let print = self.prints.get(&path).copied();
                self.printed.push(path);
                Some(ReadAnswer::Print(print))
            }
            ReadCall::Find(asked) => {
                let found = self
                    .prints
                    .iter()
                    .find(|(path, _)| {
                        std::path::Path::new(path.as_str()).starts_with(&asked.root)
                            && path
                                .rsplit(['/', '\\'])
                                .next()
                                .is_some_and(|name| name.contains(&asked.name))
                    })
                    .map(|(path, print)| Found {
                        path: path.clone(),
                        print: *print,
                    });
                self.found.push(asked.root);
                Some(ReadAnswer::Found(found))
            }
            ReadCall::Files(_)
            | ReadCall::Machine
            | ReadCall::Daemon
            | ReadCall::Log(_)
            | ReadCall::Harnesses { .. }
            | ReadCall::HarnessChange(_)
            | ReadCall::RegistryAgents
            | ReadCall::Ask(_)
            | ReadCall::Lineage(_) => None,
        }
    }
}
