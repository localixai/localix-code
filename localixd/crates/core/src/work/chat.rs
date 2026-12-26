//! A task's chat, checked against the store's record of that session: it must be one of the
//! daemon's sessions, in the task's root or a folder under it, and in a harness the device may
//! list there (S1): a device never ties a task to, and so learns of, a chat it may not read.
//! A new task's root is known here; a changed task's only when its change is checked
//! (`asked.rs`), which also checks that one chat is one task's at most. An application's own dialog
//! (`ai.localix/kind` `aside`) is no chat here, whoever names it: each device that may read the task
//! would be told its id.

use localixd_contracts::access::Capability;
use localixd_contracts::ids::SessionId;
use localixd_contracts::store::{Chat, SessionRecord};

use super::asked::{Change, Found};
use super::change::invalid;
use super::{ChatFor, Waiting, Work};
use crate::World;
use crate::access::refused;
use crate::effect::StoreCall;
use crate::machine::{self, Caller};

/// The store is asked for the record of the chat a change names; the change goes on with it.
pub(super) fn find(world: &mut World, from: Caller, session: SessionId, then: ChatFor) {
    if world.asides.contains(&session) {
        return world.answer(from.conn, from.req, Err(invalid("no such chat")));
    }
    let then = Box::new(then);
    let waiting = machine::Waiting::Work(Waiting::Chat { from, then });
    world.store(StoreCall::Get(session), waiting);
}

impl Work {
    /// The store's record of the chat a change named: the change goes on with it, or is refused.
    pub(super) fn chat_found(
        &mut self,
        world: &mut World,
        from: Caller,
        then: ChatFor,
        record: Option<SessionRecord>,
    ) {
        let Some(grant) = world.grant_of(from.conn) else {
            return;
        };
        let Some(record) = record else {
            return world.answer(from.conn, from.req, Err(invalid("no such chat")));
        };
        let chat = Chat {
            session: record.id,
            harness: record.harness,
        };
        let (root, asked) = match then {
            ChatFor::Update(asked) => {
                let found = Some(Found {
                    chat,
                    cwd: record.cwd,
                });
                return self.submit(world, from, Change::Update { asked, chat: found });
            }
            ChatFor::Create { root, asked } => (root, asked),
        };
        if !crate::folder::under_folder(&record.cwd, &root, world.paths) {
            let error = invalid("that chat is in another folder");
            return world.answer(from.conn, from.req, Err(error));
        }
        if !crate::access::may_list(&grant, Some(&record.cwd), &chat.harness) {
            let error = refused(Capability::SessionsRead);
            return world.answer(from.conn, from.req, Err(error));
        }
        self.submit(
            world,
            from,
            Change::Create {
                root,
                asked,
                chat: Some(chat),
            },
        );
    }
}
