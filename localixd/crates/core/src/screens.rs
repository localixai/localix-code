//! The devices with a screen on this machine (`docs/protocol.md`, "`_ai.localix/screens/*`"):
//! listed, started, stopped, deleted and, for a client on this machine, opened. The program that runs them
//! is the shell's keeper's: each call is handed to it ([`Effect::Screens`]) and its answer comes
//! back ([`Input::Screens`]). What stays here is what the program does not know: which devices a
//! client asked to start and that are not up yet, so every client sees one start and a second ask
//! waits for the first (an emulator boots for a minute); and which systems a device is being made
//! of, for the same. A device just made is started as any other. The devices are told
//! (`screens/changed`) as a start begins and as a start, a stop or a delete ends, whoever asked and whatever
//! came of it, to the clients whose device may use them. Nothing asks the program on a period
//! (E5): a device started by hand is seen at the next list.
//!
//! [`Effect::Screens`]: crate::Effect::Screens
//! [`Input::Screens`]: crate::Input::Screens

mod call;

use std::collections::BTreeMap;
use std::collections::btree_map::Entry;

use localixd_contracts::access::{Capability, RefusalReason};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::Bare;
use localixd_contracts::ext::notifications::{Notify, ScreensChangedNote};
use localixd_contracts::ext::screens::{
    ScreenId, ScreenOs, ScreenParams, ScreenState, Screens as Listed, ScreensCreateParams,
    ScreensCreateResult, ScreensOpenResult, TwinState,
};
use localixd_contracts::wire::{Count, Open};
use serde_json::json;

use crate::access::refusal;
use crate::io::{ScreensAnswer, ScreensAsk};
use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::world::Dest;
use crate::{ConnId, Effect, HarnessConn, Peer, World};

pub use call::Call;

/// What waits for the keeper's answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Waiting {
    /// A list, for whom.
    List(Caller),
    /// The start of a device; who asked is in [`Screens`].
    Start(ScreenId),
    /// A stop or a device deleted, for whom.
    Ended(Caller),
    /// The program's download; who asked is in [`Screens`].
    Install,
    /// A new device of a system; who asked is in [`Screens`].
    Create(ScreenOs),
    /// An address of a screen, for whom.
    Open(Caller),
}

/// The devices' family.
#[derive(Debug, Default)]
pub struct Screens {
    /// The devices as the keeper last answered them; none before the first answer.
    known: Option<Listed>,
    /// The devices being started, each with who waits for it.
    starting: BTreeMap<ScreenId, Vec<Caller>>,
    /// The systems a device is being made of, each with who waits for it.
    making: BTreeMap<ScreenOs, Vec<Caller>>,
    /// Who waits for the program itself; none asked, none.
    installing: Vec<Caller>,
    /// How much of it came, and its size, while it is on its way.
    came: (u64, Option<u64>),
}

/// What the keeper's answer brought beside the devices.
#[derive(Debug, Clone)]
enum Got {
    /// Nothing more.
    Devices,
    /// The address of a screen.
    Address(String),
    /// A device just made.
    Made(ScreenId),
}

impl Screens {
    /// The keeper's answer to what waited for it.
    pub(crate) fn back(&mut self, world: &mut World, waiting: Waiting, answer: ScreensAnswer) {
        let answered = match answer {
            ScreensAnswer::Listed(devices) => {
                self.known = Some(*devices);
                Ok(Got::Devices)
            }
            ScreensAnswer::Created(id, devices) => {
                self.known = Some(*devices);
                Ok(Got::Made(id))
            }
            ScreensAnswer::Opened(url) => Ok(Got::Address(url)),
            ScreensAnswer::Refused(words) => Err((-32600, "Invalid request", words)),
            ScreensAnswer::Failed(words) => Err((-32603, "Internal error", words)),
        };
        let answered = answered.map_err(|(code, why, words)| {
            Error::new(code, format!("{why}: {words}")).data(json!({ "reason": words }))
        });
        let done = |world: &mut World, from: Caller, of: Result<Got, Error>| match of {
            Ok(_) => world.answer_with(from.conn, from.req, &Bare::default()),
            Err(error) => world.answer(from.conn, from.req, Err(error)),
        };
        match waiting {
            Waiting::List(from) => match (answered, self.now()) {
                (Ok(_), Some(devices)) => world.answer_with(from.conn, from.req, &devices),
                (Err(error), _) => world.answer(from.conn, from.req, Err(error)),
                (Ok(_), None) => {
                    world.answer(from.conn, from.req, Err(Error::internal_error()));
                }
            },
            Waiting::Start(id) => {
                let asked = self.starting.remove(&id).unwrap_or_default();
                // Told first, so a client answered already has the devices as they are.
                self.tell(world);
                for from in asked {
                    done(world, from, answered.clone());
                }
            }
            Waiting::Install => {
                let asked = std::mem::take(&mut self.installing);
                self.tell(world);
                for from in asked {
                    done(world, from, answered.clone());
                }
            }
            Waiting::Create(os) => {
                let asked = self.making.remove(&os).unwrap_or_default();
                let made = match answered {
                    Ok(Got::Made(id)) => {
                        // Told `starting` first: the answer's device is on its way already.
                        self.start(world, id.clone(), None);
                        Ok(ScreensCreateResult { id, meta: None })
                    }
                    Ok(Got::Devices | Got::Address(_)) => Err(Error::internal_error()),
                    Err(error) => Err(error),
                };
                for from in asked {
                    match &made {
                        Ok(made) => world.answer_with(from.conn, from.req, made),
                        Err(error) => world.answer(from.conn, from.req, Err(error.clone())),
                    }
                }
            }
            Waiting::Ended(from) => {
                self.tell(world);
                done(world, from, answered);
            }
            Waiting::Open(from) => match answered {
                Ok(Got::Address(url)) => {
                    let opened = ScreensOpenResult { url, meta: None };
                    world.answer_with(from.conn, from.req, &opened);
                }
                Ok(Got::Devices | Got::Made(_)) => {
                    world.answer(from.conn, from.req, Err(Error::internal_error()));
                }
                Err(error) => world.answer(from.conn, from.req, Err(error)),
            },
        }
    }

    /// Starts `id` for whoever waits: once however many ask, told as it begins.
    fn start(&mut self, world: &mut World, id: ScreenId, from: Option<Caller>) {
        match self.starting.entry(id.clone()) {
            Entry::Occupied(mut under_way) => under_way.get_mut().extend(from),
            Entry::Vacant(none) => {
                none.insert(from.into_iter().collect());
                ask(world, Waiting::Start(id.clone()), ScreensAsk::Start(id));
                self.tell(world);
            }
        }
    }

    /// The program's bytes as they come, told to whoever may use the devices.
    pub(crate) fn coming(&mut self, world: &mut World, received: u64, size: Option<u64>) {
        if !self.installing.is_empty() {
            self.came = (received, size);
            self.tell(world);
        }
    }

    /// The devices as last heard, those being started and the program on its way said so.
    fn now(&self) -> Option<Listed> {
        let mut devices = self.known.clone()?;
        for device in &mut devices.devices {
            if self.starting.contains_key(&device.id) {
                device.state = Open::Known(ScreenState::Starting);
            }
        }
        if !self.installing.is_empty() {
            let (received, size) = self.came;
            devices.twin = Open::Known(TwinState::Coming);
            devices.received = Some(Count::capped(received));
            devices.size = size.map(Count::capped).or(devices.size);
        }
        Some(devices)
    }

    /// Tells the devices to every client whose device may use them.
    fn tell(&self, world: &mut World) {
        let Some(devices) = self.now() else {
            return;
        };
        let may = |peer: &Peer| peer.initialized() && peer.may(Capability::TerminalsShell);
        let hearers = world.peers().matching(may);
        world.tell(hearers, ScreensChangedNote::NAME, &devices);
    }
}

fn ask(world: &mut World, waiting: Waiting, ask: ScreensAsk) {
    let asked = world.ask(machine::Waiting::Screens(waiting), Dest::Machine);
    world.out.push(Effect::Screens(asked, ask));
}

impl Machine for Screens {
    type Call = Call;
    type Note = machine::Unfilled;
    type Waiting = Waiting;
    type Due = machine::Unfilled;
    type HarnessCall = machine::Unfilled;
    type HarnessNote = machine::Unfilled;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        match call {
            Call::List(_) => ask(world, Waiting::List(from), ScreensAsk::List),
            Call::Start(ScreenParams { id, .. }) => self.start(world, id, Some(from)),
            // Two of one system at once would be given one name, and a press made twice is one.
            Call::Create(ScreensCreateParams { os, .. }) => {
                let waits = self.making.entry(os).or_default();
                waits.push(from);
                if waits.len() == 1 {
                    ask(world, Waiting::Create(os), ScreensAsk::Create(os));
                }
            }
            Call::Stop(ScreenParams { id, .. }) => {
                ask(world, Waiting::Ended(from), ScreensAsk::Stop(id));
            }
            Call::Remove(ScreenParams { id, .. }) => {
                ask(world, Waiting::Ended(from), ScreensAsk::Remove(id));
            }
            Call::Install(_) => {
                self.installing.push(from);
                if self.installing.len() == 1 {
                    self.came = (0, None);
                    ask(world, Waiting::Install, ScreensAsk::Install);
                    self.tell(world);
                }
            }
            // The address is this machine's loopback: another device has the `screen` channel.
            Call::Open(_) if !world.at_this_machine(from.conn) => {
                let refused = refusal(RefusalReason::NotHere, Some(Capability::TerminalsShell));
                world.answer(from.conn, from.req, Err(refused));
            }
            Call::Open(ScreenParams { id, .. }) => {
                ask(world, Waiting::Open(from), ScreensAsk::Open(id));
            }
        }
    }

    fn note(&mut self, _world: &mut World, _conn: ConnId, _note: machine::Unfilled) {}

    fn harness_call(&mut self, _world: &mut World, _from: HarnessCaller, _: machine::Unfilled) {}

    fn harness_note(&mut self, _world: &mut World, _conn: HarnessConn, _: machine::Unfilled) {}

    /// Only [`Input::Screens`](crate::Input::Screens) answers a call of the devices'.
    fn answered(&mut self, _world: &mut World, _waiting: Waiting, _reply: Reply) {}

    fn due(&mut self, _world: &mut World, _due: machine::Unfilled) {}

    fn event(&mut self, _world: &mut World, _event: &machine::Event) {}

    fn closed(&mut self, _world: &mut World, _conn: ConnId) {}
}
