//! The person's settings: `_ai.localix/prefs/get` (every key with its value), `_ai.localix/prefs/
//! set` (one key given a value, or taken away with `null`) and `_ai.localix/prefs/changed`, told
//! to every client. One map for the machine, so every client reads the same settings (D5: the
//! store keeps it).
//!
//! The daemon keeps keys and never reads a value (D1 in spirit: a value is a client's, as a
//! model's value is a harness's); each client owns the schema of the keys it uses, and a key's
//! first segment may name the product that owns it (`desktop.theme`). The map is read from the
//! store once, at boot ([`Core::with_prefs`](crate::Core::with_prefs)), and held here; a change
//! is written to the store one key at a time and answered, and told, only once the store has
//! kept it, so a client never sees a setting a restart would lose. A call that changes nothing
//! is answered with the map and neither written nor told.
//!
//! The map is bounded (S6): a key's form and its 64 bytes are the contract's ([`PrefKey`],
//! `-32602` when it does not parse), a value is at most [`PREF_VALUE_MAX`] bytes of JSON and the
//! map at most [`PREFS_MAX`] keys, each refused here with `-32602` and nothing kept, never
//! another key dropped. Every device may read and change the map, as it is the person's own and
//! no device's to grant (S1: the rows are `Free`), but for one key: [`SESSION_MODES`], which starts
//! a new chat of any device in a mode, so only a device that may configure sessions changes it.

use localixd_contracts::access::{Capability, RefusalReason};
use localixd_contracts::acp::Error;
use localixd_contracts::ext::Bare;
use localixd_contracts::ext::notifications::{Notify, PrefsChangedNote};
use localixd_contracts::ext::prefs::{
    PREF_VALUE_MAX, PREFS_MAX, PrefKey, Prefs as Map, PrefsChanged, PrefsResult, PrefsSetParams,
};
use serde_json::Value;

use crate::access::touches::{Touched, Touches};
use crate::access::{allows, internal_details, invalid_reason, refusal};
use crate::effect::StoreCall;
use crate::files::given;
use crate::input::StoreAnswer;
use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::route::{Family, Parsed, params};
use crate::{ConnId, HarnessConn, Level, Log, Peer, World};

/// The one key whose change needs a capability, `sessions.configure`: the mode a new chat starts
/// in, by harness, which every client applies to its own new chats unasked. The daemon knows its
/// name alone; its value is the clients', as every other's.
const SESSION_MODES: &str = "chat.modes";

/// A client's request of the settings.
#[derive(Debug, PartialEq)]
pub enum Call {
    /// `_ai.localix/prefs/get`.
    Get(Bare),
    /// `_ai.localix/prefs/set`.
    Set(PrefsSetParams),
}

impl Family for Call {
    fn parse(method: &str, given: Value) -> Parsed<Self> {
        let given = self::given(given);
        Parsed::Mine(match method {
            "_ai.localix/prefs/get" => params(given).map(Self::Get),
            "_ai.localix/prefs/set" => params(given).map(Self::Set),
            _ => return Parsed::Other(given),
        })
    }

    fn method(&self) -> &'static str {
        match self {
            Self::Get(_) => "_ai.localix/prefs/get",
            Self::Set(_) => "_ai.localix/prefs/set",
        }
    }
}

/// Neither call names anything the gate reads: every device may read and change the map, and the
/// one key that needs more is decided here (`Prefs::refused`).
impl Touches for Call {
    fn touches(&self) -> Touched<'_> {
        match self {
            Self::Get(_) | Self::Set(_) => Touched::NOTHING,
        }
    }
}

/// What the settings wait for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Waiting {
    /// The store keeping a change of one key: who asked, its value before and the one written.
    Kept {
        /// The caller to answer.
        from: Caller,
        /// The key changed.
        key: PrefKey,
        /// Its value before the change, put back when the store refuses; none when it had none.
        before: Option<Value>,
        /// The value written; none when the key was removed.
        wrote: Option<Value>,
    },
}

/// The person's settings.
#[derive(Debug, Default)]
pub struct Prefs {
    /// Every key kept, with its value.
    kept: Map,
}

impl Prefs {
    /// The machine over the map the store kept.
    #[must_use]
    pub const fn new(kept: Map) -> Self {
        Self { kept }
    }

    /// The map as an answer.
    fn result(&self) -> PrefsResult {
        PrefsResult {
            prefs: self.kept.clone(),
            meta: None,
        }
    }

    /// The value `asked` leaves its key with (none when removed), or why it is refused: a
    /// value over its bound, or a new key past the map's.
    fn checked(&self, asked: &PrefsSetParams) -> Result<Option<Value>, Error> {
        let refused = |reason: String| Err(invalid_reason(&reason));
        if asked.value.is_null() {
            return Ok(None);
        }
        let bytes = asked.value.to_string().len();
        if bytes > PREF_VALUE_MAX {
            return refused(format!(
                "a pref's value is at most {PREF_VALUE_MAX} bytes of JSON; {} has {bytes}",
                asked.key
            ));
        }
        if !self.kept.contains_key(&asked.key) && self.kept.len() >= PREFS_MAX {
            return refused(format!(
                "at most {PREFS_MAX} prefs are kept; remove one before adding {}",
                asked.key
            ));
        }
        Ok(Some(asked.value.clone()))
    }

    /// Why `conn` may not change `key`: the mode new chats start in is `sessions.configure`'s to
    /// change (S1), and an `ask` is no, as nobody is asked for a setting.
    fn refused(world: &World, conn: ConnId, key: &PrefKey) -> Option<Error> {
        if key.as_str() != SESSION_MODES {
            return None;
        }
        let needed = Capability::SessionsConfigure;
        let reason = match world.peers().get(conn).map(Peer::grant) {
            Some(grant) if allows(grant, needed, None, None) => return None,
            Some(grant) if grant.has_no_role() => RefusalReason::NoRole,
            Some(_) => RefusalReason::NotGranted,
            None => RefusalReason::Revoked,
        };
        Some(refusal(reason, Some(needed)))
    }

    /// A set or a removal: the store keeps the change before anything else is done.
    fn set(&mut self, world: &mut World, from: Caller, asked: PrefsSetParams) {
        if let Some(error) = Self::refused(world, from.conn, &asked.key) {
            return world.answer(from.conn, from.req, Err(error));
        }
        let wrote = match self.checked(&asked) {
            Ok(wrote) => wrote,
            Err(error) => return world.answer(from.conn, from.req, Err(error)),
        };
        if self.kept.get(&asked.key) == wrote.as_ref() {
            return world.answer_with(from.conn, from.req, &self.result());
        }
        let key = asked.key;
        let before = self.put(&key, wrote.clone());
        let call = StoreCall::SetPref {
            key: key.clone(),
            value: wrote.clone(),
        };
        let waiting = machine::Waiting::Prefs(Waiting::Kept {
            from,
            key,
            before,
            wrote,
        });
        world.store(call, waiting);
    }

    /// Gives `key` `value` (removes it when none), answering what it had.
    fn put(&mut self, key: &PrefKey, value: Option<Value>) -> Option<Value> {
        match value {
            Some(value) => self.kept.insert(key.clone(), value),
            None => self.kept.remove(key),
        }
    }

    /// The store's word on a change: kept, the asker is answered and every client told; refused,
    /// the key is as it was (unless another change has moved it since, which the store keeps
    /// over this one) and the asker is answered `-32603`.
    fn kept(&mut self, world: &mut World, waiting: Waiting, reply: &Reply) {
        let Waiting::Kept {
            from,
            key,
            before,
            wrote,
        } = waiting;
        if matches!(reply, Reply::Store(StoreAnswer::Done)) {
            world.answer_with(from.conn, from.req, &self.result());
            tell(world, &self.kept);
            return;
        }
        world.log(Log::new(Level::Warn, "prefs.not_kept").with("error", reply.why()));
        if self.kept.get(&key) == wrote.as_ref() {
            self.put(&key, before);
        }
        let error = internal_details("the store did not keep the pref");
        world.answer(from.conn, from.req, Err(error));
    }
}

/// `_ai.localix/prefs/changed` to every client that said `initialize` (the world sends it only
/// to those that advertised the extension), the one that asked included.
fn tell(world: &mut World, kept: &Map) {
    let told = PrefsChanged {
        prefs: kept.clone(),
    };
    let hearers = world.peers().matching(Peer::initialized);
    world.tell(hearers, PrefsChangedNote::NAME, &told);
}

impl Machine for Prefs {
    type Call = Call;
    type Note = machine::Unfilled;
    type Waiting = Waiting;
    type Due = machine::Unfilled;
    type HarnessCall = machine::Unfilled;
    type HarnessNote = machine::Unfilled;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        match call {
            Call::Get(_) => world.answer_with(from.conn, from.req, &self.result()),
            Call::Set(asked) => self.set(world, from, asked),
        }
    }

    fn note(&mut self, _world: &mut World, _conn: ConnId, _note: machine::Unfilled) {}

    fn harness_call(&mut self, _world: &mut World, _from: HarnessCaller, _: machine::Unfilled) {}

    fn harness_note(&mut self, _world: &mut World, _conn: HarnessConn, _: machine::Unfilled) {}

    fn answered(&mut self, world: &mut World, waiting: Waiting, reply: Reply) {
        self.kept(world, waiting, &reply);
    }

    fn due(&mut self, _world: &mut World, _due: machine::Unfilled) {}

    fn event(&mut self, _world: &mut World, _event: &machine::Event) {}

    fn closed(&mut self, _world: &mut World, _conn: ConnId) {}
}
