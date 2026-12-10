//! How the hub routes a stream to a machine (docs/link.md, "Streams and the spare"): a client's
//! stream binds the machine's spare when it holds one, else is asked of its link
//! (`{"open":"<id>"}`) and joined when the machine dials `/v1/stream/<id>`. A client is a case's
//! end of the stream ([`crate::StreamEnd`]) or another daemon on `/v1/connect/<device>`, which
//! reaches only a machine its account's log holds (4403 `untrusted` otherwise, another account's
//! included, and for a caller the log does not hold) that is online (4404).

use super::{Admitted, Attached, Command, Hub, Refusal, StreamParts, Toward, UNTRUSTED};
use crate::relay::{Received, Tamper, Way};
use serde_json::json;
use std::sync::mpsc::{Receiver, SyncSender, sync_channel};

/// A stream asked of a link, waiting for the machine's dial.
pub(in crate::relay) struct Pending {
    device: String,
    stream: usize,
    client: Client,
}

impl Pending {
    /// The connection of a client that is a socket.
    pub(super) const fn client_conn(&self) -> Option<u64> {
        match &self.client {
            Client::Socket { conn, .. } => Some(*conn),
            Client::Case { .. } => None,
        }
    }
}

/// Who opened a stream.
enum Client {
    /// A case: its end is made when the machine dials.
    Case {
        browser: SyncSender<Received>,
        from_daemon: Receiver<Received>,
        reply: SyncSender<Result<StreamParts, String>>,
    },
    /// Another daemon's `/v1/connect/<device>`.
    Socket {
        conn: u64,
        commands: SyncSender<Command>,
    },
}

impl Hub {
    /// A case's stream: on the spare when one is held and no link is named, else asked of the
    /// `via`-th link dialled (from 1), or of the newest one open.
    pub(super) fn stream(
        &mut self,
        via: Option<usize>,
        reply: SyncSender<Result<StreamParts, String>>,
    ) {
        let link = match via {
            Some(n) => self.links.get(n.wrapping_sub(1)).filter(|link| link.open),
            None => self.open().last(),
        };
        let Some(device) = link.map(|link| link.device.clone()) else {
            let _left = reply.try_send(Err(format!("no link up to ask (link {via:?})")));
            return;
        };
        self.streams += 1;
        let stream = self.streams;
        let (browser, from_daemon) = sync_channel(4096);
        let tamper = self.tamper.clone();
        if via.is_none()
            && let Some((_, spare)) = self.spares.remove(&device)
        {
            let parts = StreamParts {
                stream,
                commands: spare.clone(),
                from_daemon,
                tamper: tamper.clone(),
            };
            let attached = attached(Toward::Case(browser), Way::ToBrowser, tamper, stream);
            let attach = spare.try_send(Command::Attach(attached));
            let _left = reply.try_send(
                attach
                    .map(|()| parts)
                    .map_err(|error| format!("the spare is gone: {error}")),
            );
            return;
        }
        let client = Client::Case {
            browser,
            from_daemon,
            reply,
        };
        if let Err(Client::Case { reply, .. }) = self.ask(&device, stream, client) {
            let _left = reply.try_send(Err("the link is gone".into()));
        }
    }

    /// Another daemon's connection to `to`: refused unless both are in its account's log and
    /// `to` is online.
    pub(super) fn connect(&mut self, who: Admitted, to: &str) -> Result<(), Refusal> {
        if !self.trusted(&who.account, &who.device) || !self.trusted(&who.account, to) {
            return Err(UNTRUSTED);
        }
        if !self.open().any(|link| link.device == to) {
            return Err(OFFLINE);
        }
        (self.conns).insert(who.conn, (who.device.clone(), who.commands.clone()));
        self.streams += 1;
        let stream = self.streams;
        if let Some((_, spare)) = self.spares.remove(to) {
            let (machine, client) = ends(&spare, &who.commands, stream, self.tamper.clone());
            let _gone = spare.try_send(Command::Attach(machine));
            let _gone = who.commands.try_send(Command::Attach(client));
            return Ok(());
        }
        let client = Client::Socket {
            conn: who.conn,
            commands: who.commands,
        };
        self.ask(to, stream, client).map_err(|_gone| OFFLINE)
    }

    /// `{"open":"stream-<n>"}` on `device`'s link, the client kept until the machine dials.
    fn ask(&mut self, device: &str, stream: usize, client: Client) -> Result<(), Client> {
        let Some(link) = self.open().filter(|link| link.device == device).last() else {
            return Err(client);
        };
        let id = format!("stream-{stream}");
        let open = json!({ "open": id }).to_string();
        if link.commands.try_send(Command::Text(open)).is_err() {
            return Err(client);
        }
        let device = device.to_owned();
        self.pending.insert(
            id,
            Pending {
                device,
                stream,
                client,
            },
        );
        Ok(())
    }

    /// The machine's dial of a stream asked of it: joined to its client; refused 4404 for an id
    /// not asked of this device, 4403 for a device the log does not hold.
    pub(super) fn claim(
        &mut self,
        id: &str,
        who: Admitted,
        reply: &SyncSender<Result<Attached, Refusal>>,
    ) {
        if !self.trusted(&who.account, &who.device) {
            let _left = reply.try_send(Err(UNTRUSTED));
            return;
        }
        let asked = self
            .pending
            .remove(id)
            .filter(|pending| pending.device == who.device);
        let Some(Pending { stream, client, .. }) = asked else {
            let _left = reply.try_send(Err(OFFLINE));
            return;
        };
        (self.conns).insert(who.conn, (who.device.clone(), who.commands.clone()));
        let tamper = self.tamper.clone();
        match client {
            Client::Case {
                browser,
                from_daemon,
                reply: case,
            } => {
                let machine = attached(
                    Toward::Case(browser),
                    Way::ToBrowser,
                    tamper.clone(),
                    stream,
                );
                let _left = reply.try_send(Ok(machine));
                let parts = StreamParts {
                    stream,
                    commands: who.commands,
                    from_daemon,
                    tamper,
                };
                let _left = case.try_send(Ok(parts));
            }
            Client::Socket { commands, .. } => {
                let (machine, client) = ends(&who.commands, &commands, stream, tamper);
                let _left = reply.try_send(Ok(machine));
                let _gone = commands.try_send(Command::Attach(client));
            }
        }
    }

    /// The account's machines online that its log holds, `GET /v1/machines`'s body.
    pub(super) fn machines(&self, account: &str) -> String {
        let listed: Vec<_> = self
            .open()
            .filter(|link| link.account == account && self.trusted(account, &link.device))
            .map(|link| {
                json!({
                    "device": link.device,
                    "name": link.hello["name"],
                    "hostname": link.hello["hostname"],
                    "version": link.hello["version"],
                    "noise": link.hello["noise"],
                    "since": link.since,
                })
            })
            .collect();
        serde_json::Value::from(listed).to_string()
    }
}

/// A machine not on its link, or a stream id not asked of the device.
const OFFLINE: Refusal = (4404, "offline");

fn attached(toward: Toward, way: Way, tamper: Option<Tamper>, stream: usize) -> Attached {
    Attached {
        toward,
        way,
        tamper,
        stream,
    }
}

/// The two ends of a stream between sockets: the machine's, whose frames go to the client, and
/// the client's, whose frames go to the machine.
fn ends(
    machine: &SyncSender<Command>,
    client: &SyncSender<Command>,
    stream: usize,
    tamper: Option<Tamper>,
) -> (Attached, Attached) {
    let to_client = Toward::Socket(client.clone());
    let to_machine = Toward::Socket(machine.clone());
    (
        attached(to_client, Way::ToBrowser, tamper.clone(), stream),
        attached(to_machine, Way::ToDaemon, tamper, stream),
    )
}
