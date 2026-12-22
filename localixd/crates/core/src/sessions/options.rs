//! `session/set_config_option`: the daemon's picker's `<harness>/<model>` set as the harness's own
//! model option (one of another harness moves a session with no turn yet, `moves.rs`), any other
//! option passed on when the session offers it; every other watcher hears the options that result.
//! A session its harness has not open now (its process gave way to a newer build, or its file was
//! written outside) is opened there again first, as for a prompt.
//! A value the picker or a select of the harness does not offer is `-32602` naming the values it
//! offers now (ACP session config options: the values offered are the values taken).

use localixd_contracts::acp::Error;
use localixd_contracts::ids::SessionId;
use serde_json::{Value, json};

use super::live::Work;
use super::moves::Pick;
use super::{Sessions, Wait, Waiting};
use crate::machine::{self, Caller};
use crate::{ConnId, World};

impl Sessions {
    pub(super) fn configure(
        &mut self,
        world: &mut World,
        from: Caller,
        id: SessionId,
        mut raw: Value,
    ) {
        let Some(live) = self.live.get(&id) else {
            return world.answer(
                from.conn,
                from.req,
                Err(Error::session_not_found(id.as_str().to_owned())),
            );
        };
        if !live.open {
            let grant = super::narrowed::grant_of(world, from.conn);
            return self.attach(world, id, Work::Configure { from, raw, grant });
        }
        if live.moving {
            let reason = "the session is moving to another harness; ask again once it answers";
            let error = Error::invalid_params().data(json!({ "reason": reason }));
            return world.answer(from.conn, from.req, Err(error));
        }
        if raw["configId"] == super::picker::PICKER_ID
            && let Some(value) = raw["value"].as_str().map(str::to_owned)
        {
            // The daemon's picker: a model of the session's harness, set as its own model option;
            // one of another harness moves a session that has had no turn there.
            match self.pick(world, &id, &value) {
                Pick::Model(config, model) => {
                    raw["configId"] = config;
                    raw["value"] = model.into();
                }
                Pick::Same => {
                    let options = self.state_for(world, &id, from.conn)["configOptions"].take();
                    return world.answer(
                        from.conn,
                        from.req,
                        Ok(json!({ "configOptions": options })),
                    );
                }
                Pick::Move(harness, model) => {
                    return self.move_to(world, from, &id, &harness, model);
                }
                Pick::Refused(reason) => {
                    let picker = &self.state_for(world, &id, from.conn)["configOptions"][0];
                    let values = super::remade::values(picker);
                    let data = json!({ "value": value, "reason": reason, "values": values });
                    let error = Error::invalid_params().data(data);
                    return world.answer(from.conn, from.req, Err(error));
                }
            }
        }
        let Some(live) = self.live.get_mut(&id) else {
            return;
        };
        let config = raw["configId"].clone();
        let Some(option) = live
            .options
            .iter()
            .find(|option| option["configId"] == config)
        else {
            let error = Error::invalid_params()
                .data(json!({ "configId": config, "reason": "no such option" }));
            return world.answer(from.conn, from.req, Err(error));
        };
        // A select takes the values it offers now, and says them when asked another.
        if option["type"] == "select" && !super::remade::offered(option, &raw["value"]) {
            let data = json!({ "configId": config, "value": raw["value"], "reason": "not a value this option offers", "values": super::remade::values(option) });
            return world.answer(from.conn, from.req, Err(Error::invalid_params().data(data)));
        }
        live.spoke_at = Some(world.now());
        raw["sessionId"] = live.harness_session.clone().into();
        let harness = live.harness.clone();
        self.settle_later(world, &id);
        let waiting = machine::Waiting::Sessions(Waiting(Wait::Configured { from, id }));
        if let Err(error) = world.ask_harness(&harness, "session/set_config_option", raw, waiting) {
            world.answer(from.conn, from.req, Err(error));
        }
    }

    /// The harness set the option: every watcher hears the options that result, the asker in its
    /// answer.
    pub(super) fn configured(
        &mut self,
        world: &mut World,
        from: Caller,
        id: &SessionId,
        result: Result<Value, Error>,
    ) {
        let answer = match result {
            Ok(answer) => answer,
            Err(error) => return world.answer(from.conn, from.req, Err(error)),
        };
        let harness = self.live.get_mut(id).map(|live| {
            if let Some(options) = answer["configOptions"].as_array() {
                live.options.clone_from(options);
            }
            live.harness.clone()
        });
        if let Some(harness) = harness {
            self.learn_from_session(world, &harness, answer.get("configOptions"));
        }
        self.answer_options(world, id, from);
    }

    /// Every other watcher hears the session's options, and `from`, who changed them, is answered
    /// with them as its device is shown them.
    pub(super) fn answer_options(&mut self, world: &mut World, id: &SessionId, from: Caller) {
        let mut options = self.tell_options(world, id, Some(from.conn));
        if let Some(live) = self.live.get(id) {
            super::picker::shown_to(world, from.conn, &live.cwd, &mut options);
        }
        world.answer(from.conn, from.req, Ok(json!({ "configOptions": options })));
    }

    /// Every watcher but `except` hears the session's options as the picker presents them now
    /// (`config_option_update`); they are returned for the answer.
    pub(super) fn tell_options(
        &mut self,
        world: &mut World,
        id: &SessionId,
        except: Option<ConnId>,
    ) -> Value {
        let options = self.state_of(world, id)["configOptions"].take();
        let update = json!({ "sessionUpdate": "config_option_update", "configOptions": options });
        self.broadcast(world, id, update, except);
        options
    }
}
