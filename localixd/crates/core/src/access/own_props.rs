//! Who may name an application's own session, against a model of it (V1, S1): a question (`system`)
//! is known to the connection that made it alone, a dialog that stays (`aside`) to this machine's
//! programs, and a chat to whoever its grant lets; to any other there is no such session, through
//! every order of makings, moves and deletions.

use std::collections::BTreeMap;

use localixd_contracts::access::DeviceGrant;
use localixd_contracts::acp::CloseSessionRequest;
use localixd_contracts::frame::ReqId;
use localixd_contracts::ids::{HarnessId, SessionId};
use proptest::prelude::*;
use proptest::test_runner::RngSeed;

use super::{Access, Gate};
use crate::harnesses::Pool;
use crate::machine::{Caller, Machine as _};
use crate::sessions::{self, Event, Making};
use crate::{ConnId, World, machine, route};

/// The connections: two programs of this machine, and another device's.
const HERE: ConnId = ConnId::new(1);
const BESIDE: ConnId = ConnId::new(2);
const AWAY: ConnId = ConnId::new(3);

fn world() -> World {
    let mut world = World::new("0".to_owned(), Pool::new(Vec::new(), None), 1, 0);
    let mut away = DeviceGrant::owner();
    away.device = "web-1".to_owned().try_into().unwrap();
    let grants = [
        (HERE, DeviceGrant::local()),
        (BESIDE, DeviceGrant::local()),
        (AWAY, away),
    ];
    for (conn, grant) in grants {
        world.peers.open(conn, grant);
    }
    world
}

/// Whether the gate says there is no such session to `conn`.
fn none_there(access: &mut Access, world: &mut World, conn: ConnId, id: &SessionId) -> bool {
    let request = CloseSessionRequest::new(id.as_str().to_owned());
    let call = route::Call::Sessions(sessions::Call::Close(request));
    let req = ReqId::new(1);
    match access.gate(world, Caller { conn, req }, &call) {
        Gate::Refuse(error) => i32::from(error.code) == -32002,
        Gate::Pass | Gate::Hold(_) => false,
    }
}

proptest! {
    #![proptest_config(ProptestConfig {
        rng_seed: RngSeed::Fixed(20_261_226),
        failure_persistence: None,
        ..ProptestConfig::default()
    })]

    #[test]
    fn an_applications_own_session_is_there_for_those_it_is_known_to(
        steps in proptest::collection::vec((0..4_u8, 0..3_usize, any::<bool>()), 1..40)
    ) {
        let (mut access, mut world) = (Access::default(), world());
        let mut model: BTreeMap<SessionId, Making> = BTreeMap::new();
        for (number, kind, deleted) in steps {
            let session = SessionId::new(format!("s-{number}"));
            let harness = HarnessId::try_from("alpha".to_owned()).unwrap();
            let (harness_session, cwd) = (format!("h-{number}"), "/work".to_owned());
            let event = if deleted {
                // The list takes it from the applications' own as it hears this.
                world.asides.remove(&session);
                model.remove(&session);
                Event::Deleted { session, harness, harness_session, cwd }
            } else {
                let making = [Making::New, Making::System(HERE), Making::Aside][kind];
                let making = if model.contains_key(&session) { Making::Again } else { making };
                if making != Making::Again {
                    model.insert(session.clone(), making);
                }
                if making == Making::Aside {
                    world.asides.insert(session.clone());
                }
                Event::Created { session, harness, harness_session, cwd, making }
            };
            access.event(&mut world, &machine::Event::Sessions(event));
            for (session, making) in &model {
                for conn in [HERE, BESIDE, AWAY] {
                    let known = match making {
                        Making::New | Making::Again => true,
                        Making::System(owner) => conn == *owner,
                        Making::Aside => conn != AWAY,
                    };
                    let none = none_there(&mut access, &mut world, conn, session);
                    prop_assert_eq!(none, !known, "{:?} to {:?}", making, conn);
                }
            }
        }
    }
}
