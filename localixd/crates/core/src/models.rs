//! The models a person starred: `_ai.localix/models/favorites` (the list), `_ai.localix/models/
//! favorite` (star one or take a star away) and `_ai.localix/models/favorites_changed`, told to
//! every client. One list for the machine, so every client shows the same favourites (D5: the
//! store keeps it, in the order the models were starred).
//!
//! The list is read from the store once, at boot ([`Core::with_favorites`](crate::Core::with_favorites)),
//! and held here; a change is written whole to the store and answered, and told, only once the
//! store has kept it, so a client never sees a star a restart would lose. A call that changes
//! nothing is answered with the list and neither written nor told. The list holds at most
//! [`FAVORITES_MAX`] models (S6): a star past it is refused with `-32602`, never dropped, since
//! a person's star goes only by their word. A value is a model option's value kept as it came,
//! never read (D1); every device may read and change the list, as it is the person's own and
//! no device's to grant (S1: the rows are `Free`).

use localixd_contracts::acp::Error;
use localixd_contracts::ext::Bare;
use localixd_contracts::ext::models::{
    FAVORITES_MAX, ModelValue, ModelsFavoriteParams, ModelsFavoritesChanged, ModelsFavoritesResult,
};
use localixd_contracts::ext::notifications::{ModelsFavoritesChangedNote, Notify};
use serde_json::{Value, json};

use crate::access::touches::{Touched, Touches};
use crate::effect::StoreCall;
use crate::files::given;
use crate::input::StoreAnswer;
use crate::machine::{self, Caller, HarnessCaller, Machine, Reply};
use crate::route::{Family, Parsed, params};
use crate::{ConnId, HarnessConn, Level, Log, World};

/// A client's request of the starred models.
#[derive(Debug, PartialEq)]
pub enum Call {
    /// `_ai.localix/models/favorites`.
    List(Bare),
    /// `_ai.localix/models/favorite`.
    Star(ModelsFavoriteParams),
}

impl Family for Call {
    fn parse(method: &str, given: Value) -> Parsed<Self> {
        let given = self::given(given);
        Parsed::Mine(match method {
            "_ai.localix/models/favorites" => params(given).map(Self::List),
            "_ai.localix/models/favorite" => params(given).map(Self::Star),
            _ => return Parsed::Other(given),
        })
    }

    fn method(&self) -> &'static str {
        match self {
            Self::List(_) => "_ai.localix/models/favorites",
            Self::Star(_) => "_ai.localix/models/favorite",
        }
    }
}

/// Neither call names anything the gate reads: every device may read and change the list.
impl Touches for Call {
    fn touches(&self) -> Touched<'_> {
        match self {
            Self::List(_) | Self::Star(_) => Touched::NOTHING,
        }
    }
}

/// What the starred models wait for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Waiting {
    /// The store keeping a change: who asked, the list before it and the list written.
    Kept {
        /// The caller to answer.
        from: Caller,
        /// The list before the change, put back when the store refuses.
        before: Vec<ModelValue>,
        /// The list written.
        wrote: Vec<ModelValue>,
    },
}

/// The starred models.
#[derive(Debug, Default)]
pub struct Models {
    /// The first starred first.
    favorites: Vec<ModelValue>,
}

impl Models {
    /// The machine over the list the store kept.
    #[must_use]
    pub const fn new(favorites: Vec<ModelValue>) -> Self {
        Self { favorites }
    }

    /// The list as an answer.
    fn result(favorites: &[ModelValue]) -> ModelsFavoritesResult {
        ModelsFavoritesResult {
            favorites: favorites.to_vec(),
            meta: None,
        }
    }

    /// The list `asked` makes of the one held: the same list when it changes nothing, an error
    /// when it would pass the bound.
    fn changed(&self, asked: &ModelsFavoriteParams) -> Result<Vec<ModelValue>, Error> {
        let at = self.favorites.iter().position(|kept| *kept == asked.value);
        let mut next = self.favorites.clone();
        match (asked.on, at) {
            (true, None) if next.len() >= FAVORITES_MAX => {
                return Err(Error::invalid_params().data(json!({
                    "reason": format!("at most {FAVORITES_MAX} models may be starred"),
                })));
            }
            (true, None) => next.push(asked.value.clone()),
            (false, Some(at)) => {
                next.remove(at);
            }
            (true, Some(_)) | (false, None) => {}
        }
        Ok(next)
    }

    /// A star or an unstar: the store keeps the new list before anything else is done.
    fn star(&mut self, world: &mut World, from: Caller, asked: &ModelsFavoriteParams) {
        let wrote = match self.changed(asked) {
            Ok(wrote) if wrote != self.favorites => wrote,
            Ok(same) => return world.answer_with(from.conn, from.req, &Self::result(&same)),
            Err(error) => return world.answer(from.conn, from.req, Err(error)),
        };
        let before = std::mem::replace(&mut self.favorites, wrote.clone());
        let waiting = machine::Waiting::Models(Waiting::Kept {
            from,
            before,
            wrote: wrote.clone(),
        });
        world.store(StoreCall::SetFavorites(wrote), waiting);
    }

    /// The store's word on a change: kept, the asker is answered and every client told; refused,
    /// the list is as it was (unless another change has moved it since, which wrote the whole
    /// list over it) and the asker is answered `-32603`.
    fn kept(&mut self, world: &mut World, waiting: Waiting, reply: &Reply) {
        let Waiting::Kept {
            from,
            before,
            wrote,
        } = waiting;
        if matches!(reply, Reply::Store(StoreAnswer::Done)) {
            world.answer_with(from.conn, from.req, &Self::result(&wrote));
            tell(world, &wrote);
            return;
        }
        let said = if let Reply::Store(StoreAnswer::Failed(why)) = reply {
            why.clone()
        } else {
            "an answer of another kind".to_owned()
        };
        world.log(Log::new(Level::Warn, "models.favorites_not_kept").with("error", said.as_str()));
        if self.favorites == wrote {
            self.favorites = before;
        }
        let error = Error::internal_error()
            .data(json!({ "details": "the store did not keep the starred models" }));
        world.answer(from.conn, from.req, Err(error));
    }
}

/// `_ai.localix/models/favorites_changed` to every client that said `initialize` (the world
/// sends it only to those that advertised the extension), the one that asked included.
fn tell(world: &mut World, favorites: &[ModelValue]) {
    let told = ModelsFavoritesChanged {
        favorites: favorites.to_vec(),
    };
    let Ok(params) = world.serialized(&told) else {
        return;
    };
    let hearers: Vec<ConnId> = world
        .peers()
        .iter()
        .filter(|(_, peer)| peer.initialized())
        .map(|(conn, _)| conn)
        .collect();
    for conn in hearers {
        world.notify(conn, ModelsFavoritesChangedNote::NAME, params.clone());
    }
}

impl Machine for Models {
    type Call = Call;
    type Note = machine::Unfilled;
    type Waiting = Waiting;
    type Due = machine::Unfilled;
    type HarnessCall = machine::Unfilled;
    type HarnessNote = machine::Unfilled;

    fn call(&mut self, world: &mut World, from: Caller, call: Call) {
        match call {
            Call::List(_) => world.answer_with(from.conn, from.req, &Self::result(&self.favorites)),
            Call::Star(asked) => self.star(world, from, &asked),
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
