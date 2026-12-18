//! Access as one of the core's machines: the answers to what it asked (a manager's, the
//! store's record of a session), an ask's timeout, what the other machines raised (a session
//! made, a client that said `initialize`), and a client that left.

use localixd_contracts::access::{AccessAskResult, AskTarget, RefusalReason};
use localixd_contracts::acp::Error;

use super::desk::Stage;
use super::{Access, Call, Due, HoldId, Reach, Waiting, refusal};
use crate::input::StoreAnswer;
use crate::io::{FolderRead, ReadAnswer};
use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::{ConnId, HarnessConn, World, sessions};

impl Machine for Access {
    type Call = Call;
    type Note = machine::Unfilled;
    type HarnessCall = machine::Unfilled;
    type HarnessNote = machine::Unfilled;
    type Waiting = Waiting;
    type Due = Due;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        Self::devices(world, from, call);
    }

    fn note(&mut self, _world: &mut World, _conn: ConnId, _note: Self::Note) {}

    fn harness_call(&mut self, _world: &mut World, _from: HarnessCaller, _call: Self::HarnessCall) {
    }

    fn harness_note(&mut self, _world: &mut World, _conn: HarnessConn, _note: Self::HarnessNote) {}

    fn answered(&mut self, world: &mut World, waiting: Waiting, reply: Reply) {
        match waiting {
            Waiting::Asked { hold, conn } => {
                let answer = match reply {
                    Reply::Rpc(Ok(value)) => serde_json::from_value::<AccessAskResult>(value)
                        .ok()
                        .map(|result| result.answer),
                    Reply::Rpc(Err(_)) | Reply::Store(_) | Reply::Read(_) | Reply::Git(_) => None,
                };
                if let Some(step) = self.heard(world, hold, conn, answer) {
                    Self::release(world, hold, step);
                }
            }
            Waiting::Real(hold) => {
                let Some(mut pending) = self.held.remove(&hold) else {
                    return;
                };
                let real = match reply {
                    Reply::Read(ReadAnswer::Folder(FolderRead::Real(real))) => Some(real),
                    Reply::Read(
                        ReadAnswer::Folder(FolderRead::Missing | FolderRead::NotAFolder)
                        | ReadAnswer::Print(_)
                        | ReadAnswer::Lines(_)
                        | ReadAnswer::SessionTimes(_)
                        | ReadAnswer::Files(_)
                        | ReadAnswer::Machine(_)
                        | ReadAnswer::Daemon(_)
                        | ReadAnswer::Log(_)
                        | ReadAnswer::Harnesses(_)
                        | ReadAnswer::HarnessChanged(_)
                        | ReadAnswer::RegistryAgents(_)
                        | ReadAnswer::Lineage(_)
                        | ReadAnswer::Asked(_)
                        | ReadAnswer::Project(_),
                    )
                    | Reply::Rpc(_)
                    | Reply::Store(_)
                    | Reply::Git(_) => None,
                };
                if let Stage::Looking { target, reach, .. } = &mut pending.stage {
                    reach.read_as(*target, real);
                }
                let step = self.look(world, hold, pending);
                Self::release(world, hold, step);
            }
            Waiting::Devices(waiting) => Self::devices_failed(world, &waiting),
            Waiting::Looked(hold) => {
                let Some(mut pending) = self.held.remove(&hold) else {
                    return;
                };
                let record = match reply {
                    Reply::Store(StoreAnswer::Record(record)) => record,
                    Reply::Store(_) | Reply::Rpc(_) | Reply::Read(_) | Reply::Git(_) => {
                        // Fail closed when the store could not be read (S1): never cache or fall
                        // back to an empty target that matches every restricted device's grant.
                        let error = Error::internal_error().data("could not verify session access");
                        return Self::release(world, hold, Some(Err(error)));
                    }
                };
                if let Some(record) = record
                    && let Stage::Looking {
                        reach:
                            Reach {
                                session: Some(id), ..
                            },
                        ..
                    } = &pending.stage
                {
                    let place = AskTarget {
                        folder: Some(world.paths.normal(&record.cwd).unwrap_or(record.cwd)),
                        harness: Some(record.harness),
                    };
                    self.places.put(id.clone(), place);
                    self.places.bound(super::PLACES_MOST);
                }
                if let Stage::Looking { looked, .. } = &mut pending.stage {
                    *looked = true;
                }
                let step = self.look(world, hold, pending);
                Self::release(world, hold, step);
            }
        }
    }

    fn due(&mut self, world: &mut World, due: Due) {
        match due {
            Due::Ask(hold) => {
                let Some(mut pending) = self.held.remove(&hold) else {
                    return;
                };
                let capability = match &pending.stage {
                    Stage::Asking { needs, next, .. } => {
                        needs.get(*next).map(|need| need.capability)
                    }
                    Stage::Looking { .. } => None,
                };
                Self::end_round(world, hold, &mut pending, "timeout");
                let refused = refusal(RefusalReason::Timeout, capability);
                Self::release(world, hold, Some(Err(refused)));
            }
        }
    }

    fn event(&mut self, world: &mut World, event: &machine::Event) {
        match event {
            machine::Event::Sessions(sessions::Event::Created {
                session,
                harness,
                cwd,
                ..
            }) => {
                let place = AskTarget {
                    folder: Some(world.paths.normal(cwd).unwrap_or_else(|| cwd.clone())),
                    harness: Some(harness.clone()),
                };
                self.places.put(session.clone(), place);
                self.places.bound(super::PLACES_MOST);
            }
            machine::Event::Sessions(sessions::Event::Deleted { session, .. }) => {
                self.places.remove(session);
            }
            machine::Event::Peer(conn) => {
                self.offer(world, *conn);
            }
            machine::Event::Sessions(_)
            | machine::Event::Pool(_)
            | machine::Event::Index(_)
            | machine::Event::Access(_)
            | machine::Event::Auth(_)
            | machine::Event::Projects(_) => {}
        }
    }

    fn closed(&mut self, world: &mut World, conn: ConnId) {
        self.allowed.remove(&conn);
        let gone: Vec<HoldId> = self
            .held
            .iter()
            .filter_map(|(hold, pending)| (pending.from.conn == conn).then_some(*hold))
            .collect();
        for hold in gone {
            if let Some(mut pending) = self.held.remove(&hold) {
                Self::end_round(world, hold, &mut pending, "gone");
                let cancelled = Error::new(-32800, "Request cancelled: cancelled");
                Self::release(world, hold, Some(Err(cancelled)));
            }
        }
    }
}
