//! A project's limit in `doing` (`_ai.localix/work/limit`): set by a device with
//! `sessions.configure` on the project's root (and `sessions.read`, so its answer is one it may
//! read), once per operation with its receipt like every change of the work, a root with no task
//! yet given a project id. Once kept it is numbered with the work's changes and told to every
//! client that may read the project as `work/projectChanged`; `work/since` gives it to one that
//! was away.

use localixd_contracts::access::{Capability, DeviceGrant, RefusalReason};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::notifications::{Notify, WorkProjectChangedNote};
use localixd_contracts::ext::work::{WorkLimitParams, WorkLimitResult, WorkProjectChanged};
use localixd_contracts::ids::ProjectId;
use localixd_contracts::store::{ProjectIdentity, WorkChange};
use localixd_contracts::stream::Cursor;

use super::book::Book;
use super::change::invalid;
use super::receipt::{Answered, Checked, body_of};
use super::{Work, may, reads};
use crate::access::refusal;
use crate::{ConnId, World};

impl Work {
    /// A limit checked: the write to make, or the answer given here.
    pub(super) fn limit(
        &self,
        world: &mut World,
        grant: &DeviceGrant,
        root: Option<&str>,
        asked: &WorkLimitParams,
    ) -> Checked {
        let (body, now) = (body_of(asked), world.wall_millis());
        if let Some(answer) = self.again(grant, asked.operation_id.as_str(), &body, now) {
            return answer.map(Err);
        }
        let root = match (root, &asked.project_id) {
            (Some(root), _) => root.to_owned(),
            (None, Some(project)) => (self.book.root(project))
                .filter(|root| reads(grant, root))
                .ok_or_else(|| invalid("no such project"))?
                .to_owned(),
            (None, None) => return Err(invalid("name projectId or root, one of them")),
        };
        for capability in [Capability::SessionsRead, Capability::SessionsConfigure] {
            if !may(grant, capability, &root) {
                return Err(refusal(RefusalReason::NotGranted, Some(capability)));
            }
        }
        let (id, made) = self.project_for(world, &root, now)?;
        let doing_limit = asked.doing;
        let project = match made {
            Some(made) => ProjectIdentity {
                doing_limit,
                ..made
            },
            None => ProjectIdentity {
                doing_limit,
                ..self.identity(&id)?
            },
        };
        let said =
            (Book::said_project(&project)).ok_or_else(|| invalid("the project cannot be said"))?;
        let result = WorkLimitResult {
            project: said,
            meta: None,
        };
        if self.book.projects.get(&id) == Some(&project) {
            // Nothing changes: answered as it is, written and told to no one.
            let answer = serde_json::to_value(result);
            return Ok(Err(
                answer.map_err(|_unsaid| invalid("the project cannot be said"))?
            ));
        }
        let receipt = (grant, asked.operation_id.as_str(), body, now);
        let answered = Answered::Project(result);
        self.receipted(receipt, &answered, None, WorkChange::Project(project))
            .map(Ok)
    }

    fn identity(&self, id: &ProjectId) -> Result<ProjectIdentity, Error> {
        (self.book.projects.get(id))
            .cloned()
            .ok_or_else(|| invalid("no such project"))
    }

    /// The caller's answer to a limit kept, numbered, and told to every client that may read the
    /// project, the caller included.
    pub(super) fn kept_project(
        &mut self,
        world: &mut World,
        from: crate::machine::Caller,
        id: &ProjectId,
    ) {
        let Some(project) = self.book.projects.get(id).and_then(Book::said_project) else {
            return world.answer(
                from.conn,
                from.req,
                Err(invalid("the project cannot be said")),
            );
        };
        let grant = (world.peers().get(from.conn)).map(|peer| peer.grant().clone());
        match grant {
            Some(grant) if reads(&grant, project.root.as_str()) => {
                let result = WorkLimitResult {
                    project: project.clone(),
                    meta: None,
                };
                world.answer_with(from.conn, from.req, &result);
            }
            Some(_) => {
                let error = refusal(RefusalReason::NotGranted, Some(Capability::SessionsRead));
                world.answer(from.conn, from.req, Err(error));
            }
            None => {}
        }
        let root = project.root.as_str().to_owned();
        let cursor = self.log(world).project(id.clone(), root);
        tell_project(world, project, &cursor);
    }
}

/// `_ai.localix/work/projectChanged` to every client that speaks the extension and may read the
/// project.
fn tell_project(
    world: &mut World,
    project: localixd_contracts::ext::work::WorkProject,
    cursor: &Cursor,
) {
    let root = project.root.as_str().to_owned();
    let hearers: Vec<ConnId> = (world.peers().iter())
        .filter(|(_, peer)| peer.speaks_extension() && reads(peer.grant(), &root))
        .map(|(conn, _)| conn)
        .collect();
    let told = WorkProjectChanged {
        project,
        cursor: cursor.clone(),
    };
    if let Ok(params) = world.serialized(&told) {
        for conn in hearers {
            world.notify(conn, WorkProjectChangedNote::NAME, params.clone());
        }
    }
}
