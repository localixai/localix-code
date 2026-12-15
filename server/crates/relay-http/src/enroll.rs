//! What a device's link says (docs/RELAY.md, "Token renewal", "Enrollment", "Guests"): the
//! invites it holds for guests (`guest.rs`); `auth`, a newer
//! token, answered `authOk` and moving the device's deadline, or ending the link `4401 token`;
//! and the steps of an enrollment, passed between the new device (pending: `req`, `rev`) and the
//! account's trusted devices (`acc`, `done`), `cancel` from either side. A request must name the
//! key its link proved; an accept must name the accepting link's own device. A frame that does
//! not read, or a step its sender may not send, is dropped: the relay passes steps on, it never
//! judges a code (it never sees one). A page enrols on its own socket (`page_enroll.rs`) through
//! the same steps; a step for a device goes to its link, or to its page's socket.

use crate::relay::{Relay, Who};
use crate::socket::Step as Act;
use crate::trust::{state, tell, trusted_links};
use relay_domain::{
    Acceptance, Asked, CancelReason, Close, ConnId, DeviceId, LogState, Rid, Target,
};
use relay_wire::{
    LinkFrame, Request, Step, auth_ok_frame, cancel_frame, enroll_frame, read_link_frame,
    read_pairing,
};
use tokio_tungstenite::tungstenite::Message;

/// What the link does about a text frame from its device.
pub(crate) async fn on_text(relay: &Relay, (who, conn): (&Who, ConnId), text: &str) -> Act {
    if let Some(pairing) = read_pairing(text) {
        return crate::guest::on_pairing(relay, who, pairing);
    }
    match read_link_frame(text) {
        Some(LinkFrame::Auth(token)) => renew(relay, (who, conn), &token).await,
        Some(LinkFrame::Enroll(step)) => match state(relay, &who.proven.account).await {
            Ok(state) => {
                let trusted = state.trusts(&who.proven.device);
                let sender = Sender {
                    relay,
                    who,
                    trusted,
                    state: &state,
                };
                sender.step(&step).unwrap_or(Act::Nothing)
            }
            Err(why) => Act::End(why),
        },
        None => Act::Nothing,
    }
}

/// Passes on a step a page's enrolment socket said, as the same device's link would: the answer
/// to the page, `None` when the step is not one it may send, or why the socket ends.
pub(crate) async fn from_page(relay: &Relay, who: &Who, step: &Step) -> Result<Option<Act>, Close> {
    let state = state(relay, &who.proven.account).await?;
    let sender = Sender {
        relay,
        who,
        trusted: state.trusts(&who.proven.device),
        state: &state,
    };
    Ok(sender.step(step))
}

/// Tells each of `targets` of `account` the cancel `frame`: a device's link or page, or the
/// trusted links.
pub(crate) async fn tell_targets(relay: &Relay, who: &Who, targets: Vec<Target>, frame: &str) {
    let Ok(state) = state(relay, &who.proven.account).await else {
        return;
    };
    let sender = Sender {
        relay,
        who,
        trusted: false,
        state: &state,
    };
    for target in targets {
        sender.to_target(target, frame);
    }
}

/// A newer token for the link.
async fn renew(relay: &Relay, (who, conn): (&Who, ConnId), token: &str) -> Act {
    match relay.gate.renew(token, &who.admitted).await {
        Ok(exp) => {
            let (account, device) = (&who.proven.account, &who.proven.device);
            relay.fates.linked(account, device, conn, exp);
            Act::Send(Message::text(auth_ok_frame(exp)))
        }
        Err(_refused) => Act::End(Close::Token),
    }
}

/// The link's device sending a step: trusted by the log, or pending.
struct Sender<'a> {
    relay: &'a Relay,
    who: &'a Who,
    trusted: bool,
    state: &'a LogState,
}

impl Sender<'_> {
    /// Passes `step` on; what its own link is answered, or `None` to drop it.
    fn step(&self, step: &Step) -> Option<Act> {
        let frame = enroll_frame(step, self.me());
        match step {
            Step::Request(request) => self.request(request, &frame),
            Step::Accept { rid, signer, .. } => self.accept(rid, signer, frame),
            Step::Reveal { rid, .. } => {
                let pending = !self.trusted;
                let to =
                    pending.then(|| self.relay.enrolling.reveal(self.account(), rid, self.me()));
                self.to_device(&to??, frame);
                Some(Act::Nothing)
            }
            Step::Done { rid, .. } => {
                let to = self
                    .trusted
                    .then(|| self.relay.enrolling.done(self.account(), rid, self.me()));
                self.to_device(&to??, frame);
                Some(Act::Nothing)
            }
            Step::Cancel { rid, reason } => {
                let targets =
                    self.relay
                        .enrolling
                        .cancel(self.account(), (rid, self.me()), *reason);
                for target in targets {
                    self.to_target(target, &frame);
                }
                Some(Act::Nothing)
            }
        }
    }

    /// A pending device asks, with the key its link proved.
    fn request(&self, request: &Request, frame: &str) -> Option<Act> {
        if self.trusted || request.sign_pub != self.who.proven.key {
            return None;
        }
        let asked = (request.rid, self.me().clone());
        match self
            .relay
            .enrolling
            .request(self.account(), asked, frame.to_owned())
        {
            Asked::Forward => self.to_target(Target::Trusted(None), frame),
            Asked::Limited => return Some(cancel(&request.rid, CancelReason::Limited)),
            Asked::Duplicate => {}
        }
        Some(Act::Nothing)
    }

    /// A trusted device accepts, as itself; the first to accept is the one.
    fn accept(&self, rid: &Rid, signer: &DeviceId, frame: String) -> Option<Act> {
        if !self.trusted || signer != self.me() {
            return None;
        }
        match self.relay.enrolling.accept(self.account(), rid, self.me()) {
            Acceptance::First(new) => {
                let taken = cancel_frame(rid, CancelReason::Accepted);
                self.to_target(Target::Trusted(Some(self.me().clone())), &taken);
                self.to_device(&new, frame);
                Some(Act::Nothing)
            }
            Acceptance::Refused(reason) => Some(cancel(rid, reason)),
        }
    }

    fn to_target(&self, target: Target, frame: &str) {
        match target {
            Target::Device(device) => self.to_device(&device, frame.to_owned()),
            Target::Trusted(except) => {
                let links = trusted_links(self.relay, self.state, self.account(), except.as_ref());
                for link in links {
                    tell(&link, frame.to_owned());
                }
            }
        }
    }

    /// Passes `frame` to `device`'s link, or to its page's enrolment socket, when it holds one.
    fn to_device(&self, device: &DeviceId, frame: String) {
        let link = self.relay.presence.link_of(device);
        if let Some(link) = link.or_else(|| self.relay.page_sockets.of(device)) {
            tell(&link, frame);
        }
    }

    fn account(&self) -> &relay_domain::Sub {
        &self.who.proven.account
    }

    fn me(&self) -> &DeviceId {
        &self.who.proven.device
    }
}

/// A cancel back to the link's own device.
fn cancel(rid: &Rid, reason: CancelReason) -> Act {
    Act::Send(Message::text(cancel_frame(rid, reason)))
}
