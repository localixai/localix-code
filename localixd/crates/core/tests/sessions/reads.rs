//! What the sessions' rig answers for its harness and its machine at once: `initialize` as the
//! rig's harness is set; a folder is a folder and a project's root by the path it was named by, a
//! print as the rig holds it, and a session's file found by the id its name holds under the root
//! asked.

use localixd_core::{FolderRead, Found, ProjectRead, ReadAnswer, ReadCall, RootKind};
use serde_json::{Value, json};

use super::Rig;

impl Rig {
    /// What the rig's harness answers `initialize`: what it can do and says of itself, as set.
    pub(super) fn initialized(&self) -> Value {
        let mut answer =
            json!({ "protocolVersion": 2, "info": { "name": "fake", "version": "0" } });
        if !self.harness_caps.is_null() {
            answer["capabilities"] = self.harness_caps.clone();
        }
        if !self.harness_meta.is_null() {
            answer["_meta"] = self.harness_meta.clone();
        }
        answer
    }

    /// What the rig's machine reads: a folder is a folder and a project's root by the path it was
    /// named by, a print as the rig holds it; it reads no other files, git or machine.
    pub(crate) fn read(&mut self, call: ReadCall) -> Option<ReadAnswer> {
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
