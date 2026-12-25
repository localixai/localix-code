//! What every machine is told: an event another raised, a client gone. The core is taken apart
//! whole to tell it, so a machine added to it and not told does not compile.

use crate::ConnId;
use crate::access;
use crate::machine::{Event, Machine as _};

use super::Core;

impl Core {
    /// One event to the core (a held call released) and then to every machine.
    pub(super) fn deliver(&mut self, event: &Event) {
        if let Event::Access(access::Event::Released { hold, verdict }) = event {
            self.released(*hold, verdict.clone());
        }
        let Self {
            world,
            protocol,
            sessions,
            queues,
            index,
            access,
            files,
            git,
            host,
            auth,
            usage,
            terminals,
            models,
            prefs,
            work,
            computer,
            projects,
            daemon,
            account,
            screens,
            held: _,
            retiring: _,
            exited: _,
        } = self;
        protocol.event(world, event);
        sessions.event(world, event);
        queues.event(world, event);
        index.event(world, event);
        access.event(world, event);
        files.event(world, event);
        git.event(world, event);
        host.event(world, event);
        auth.event(world, event);
        usage.event(world, event);
        terminals.event(world, event);
        models.event(world, event);
        prefs.event(world, event);
        work.event(world, event);
        computer.event(world, event);
        projects.event(world, event);
        daemon.event(world, event);
        account.event(world, event);
        screens.event(world, event);
    }

    /// A client's connection closed: every machine lets go of what it kept for it.
    pub(super) fn left(&mut self, conn: ConnId) {
        let Self {
            world,
            protocol,
            sessions,
            queues,
            index,
            access,
            files,
            git,
            host,
            auth,
            usage,
            terminals,
            models,
            prefs,
            work,
            computer,
            projects,
            daemon,
            account,
            screens,
            held: _,
            retiring: _,
            exited: _,
        } = self;
        protocol.closed(world, conn);
        sessions.closed(world, conn);
        queues.closed(world, conn);
        index.closed(world, conn);
        access.closed(world, conn);
        files.closed(world, conn);
        git.closed(world, conn);
        host.closed(world, conn);
        auth.closed(world, conn);
        usage.closed(world, conn);
        terminals.closed(world, conn);
        models.closed(world, conn);
        prefs.closed(world, conn);
        work.closed(world, conn);
        computer.closed(world, conn);
        projects.closed(world, conn);
        daemon.closed(world, conn);
        account.closed(world, conn);
        screens.closed(world, conn);
    }
}
