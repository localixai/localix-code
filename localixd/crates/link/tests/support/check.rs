//! The link's simple model (V1), held against every step of a run: what the status says is true,
//! no stream leaks, at most one spare, every redial on the backoff's bounds or the relay's restart
//! wait, no dial once a newer link replaced this one, nothing after Stop, and a refused token
//! never dialled again: a fresh one asked for once since the last up, the next dial on a token.
//! Shared by the properties (`model.rs`) and the simulation (`sim.rs`).

#![allow(dead_code, reason = "each test file uses part of the model")]

use std::collections::{BTreeMap, BTreeSet};

use localixd_link::{
    Control, DialId, Effect, Input, Link, RESTARTING, Report, Settings, StreamEvent, StreamKey,
    Target,
};

/// Where the model has one stream.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Phase {
    Dialling,
    /// A spare open and unused.
    Open,
    Adopted,
}

/// How the link's life stands.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
enum Over {
    #[default]
    No,
    Replaced,
    Stopped,
}

/// Where the relay's refusals of the token stand.
#[derive(Debug, Default, Clone, Copy)]
struct Token {
    /// The relay refused it, and the link waits for a fresh one.
    awaiting: bool,
    /// A fresh one was asked for since the last up.
    renewed: bool,
}

/// What the model knows of one run.
#[derive(Debug, Default)]
pub(crate) struct Model {
    first_ms: u64,
    most_ms: u64,
    /// The backoff's wait as the model keeps it, and whether a said Down armed the next dial
    /// (a refused report said once still doubles the wait unsaid).
    wait_ms: u64,
    armed: bool,
    /// The latest dial of the link and whether it is open and said up.
    latest: Option<DialId>,
    said_up: bool,
    /// Whether the link was stopped, or a newer link of this device took the relay (nothing is
    /// dialled after either).
    over: Over,
    /// The wait the relay said before its restart, on the open link.
    restart_ms: Option<u64>,
    /// Where the relay's refusals of the token stand.
    token: Token,
    pub(crate) streams: BTreeMap<StreamKey, (Target, Phase)>,
    seen: BTreeSet<StreamKey>,
    /// Every key ever dialled, in order, for a run to pick from.
    pub(crate) keys: Vec<StreamKey>,
    pub(crate) dials: Vec<DialId>,
    pub(crate) ups: usize,
    pub(crate) downs: usize,
    pub(crate) adopted: usize,
}

fn millis(duration: std::time::Duration) -> u64 {
    u64::try_from(duration.as_millis()).unwrap()
}

impl Model {
    pub(crate) fn new(settings: &Settings) -> Self {
        Self {
            first_ms: millis(settings.retry_first),
            most_ms: millis(settings.retry_max).max(millis(settings.retry_first)),
            wait_ms: millis(settings.retry_first),
            ..Self::default()
        }
    }

    /// One step: `input` (`None` for the start) took the link from `was_up` to now, saying `out`.
    pub(crate) fn step(
        &mut self,
        input: Option<&Input>,
        was_up: bool,
        out: &[Effect],
        link: &Link,
    ) -> Result<(), String> {
        if self.over == Over::Stopped {
            return if out.is_empty() {
                Ok(())
            } else {
                Err(format!("effects after Stop: {out:?}"))
            };
        }
        let stop = matches!(input, Some(Input::Stop));
        self.heard_restart(input);
        for effect in out {
            self.effect(input, effect, stop)?;
        }
        if let Some(Input::Stream(key, event)) = input {
            self.stream_input(*key, event, out)?;
        }
        if stop {
            self.over = Over::Stopped;
            self.said_up = false;
            if !self.streams.is_empty() {
                return Err(format!("streams left open at Stop: {:?}", self.streams));
            }
        }
        if link.is_up() != self.said_up {
            return Err(format!(
                "is_up {} but said up {}",
                link.is_up(),
                self.said_up
            ));
        }
        let was_dropped = was_up && !link.is_up() && !stop;
        let said_down = out.iter().any(|effect| {
            matches!(
                effect,
                Effect::Report(
                    Report::Down { .. } | Report::Replaced | Report::TokenRefused { .. }
                )
            )
        });
        if was_dropped && !said_down {
            return Err(format!("an up link dropped with no Down: {out:?}"));
        }
        let spares = self
            .streams
            .values()
            .filter(|(target, phase)| *target == Target::Spare && *phase != Phase::Adopted)
            .count();
        if spares > 1 {
            return Err(format!("{spares} spares"));
        }
        if self.over == Over::No && !self.token.awaiting && link.next_due().is_none() {
            return Err("a started link with nothing due".to_owned());
        }
        Ok(())
    }

    /// A restart said on the open link names the wait of the Down its 1012 brings.
    fn heard_restart(&mut self, input: Option<&Input>) {
        let Some(Input::Control(dial, Control::Text(text))) = input else {
            return;
        };
        if Some(*dial) != self.latest || !self.said_up {
            return;
        }
        let wait = text
            .strip_prefix(r#"{"restarting":{"inMs":"#)
            .and_then(|rest| rest.strip_suffix("}}"))
            .and_then(|ms| ms.parse::<u64>().ok());
        if let Some(ms) = wait {
            self.restart_ms = Some(ms.min(self.most_ms));
        }
    }

    fn effect(&mut self, input: Option<&Input>, effect: &Effect, stop: bool) -> Result<(), String> {
        if stop && !matches!(effect, Effect::CloseStream(_) | Effect::DropControl(_)) {
            return Err(format!("Stop said {effect:?}"));
        }
        match effect {
            Effect::DialControl { dial, .. } => {
                if self.said_up || self.over == Over::Replaced {
                    return Err("a dial while up or replaced".to_owned());
                }
                self.dialled_on(input)?;
                if !self.dials.is_empty() && !std::mem::take(&mut self.armed) {
                    self.wait_ms = (self.wait_ms * 2).min(self.most_ms);
                }
                self.latest = Some(*dial);
                self.dials.push(*dial);
            }
            Effect::DropControl(dial) => {
                if self.latest != Some(*dial) {
                    return Err(format!("dropped {dial:?}, not the latest dial"));
                }
            }
            Effect::Report(Report::Up) => {
                let opened = matches!(input, Some(Input::Control(dial, Control::Opened)) if Some(*dial) == self.latest);
                if !opened || self.said_up {
                    return Err(format!("Up said on {input:?}"));
                }
                self.said_up = true;
                self.token.renewed = false;
                self.wait_ms = self.first_ms;
                self.ups += 1;
            }
            Effect::Report(Report::Down { reason, retry_in }) => {
                let retry = millis(*retry_in);
                if self.armed {
                    return Err("two Downs for one dial".to_owned());
                }
                self.down_wait(reason == RESTARTING, retry)?;
                self.armed = true;
                self.said_up = false;
                self.downs += 1;
            }
            Effect::Report(Report::Replaced) => {
                if self.over == Over::Replaced {
                    return Err("replaced twice".to_owned());
                }
                self.over = Over::Replaced;
                self.said_up = false;
                self.restart_ms = None;
            }
            Effect::Report(Report::Throttled { .. }) => {
                if !self.said_up {
                    return Err("throttled while not up".to_owned());
                }
            }
            Effect::Report(Report::Refused { .. }) => {}
            Effect::Report(Report::TokenRefused { .. }) | Effect::RenewToken => {
                self.token_effect(effect)?;
            }
            Effect::DialStream { key, target, .. } => {
                if !self.seen.insert(*key) {
                    return Err(format!("{key:?} dialled twice"));
                }
                self.keys.push(*key);
                self.streams.insert(*key, (target.clone(), Phase::Dialling));
            }
            Effect::CloseStream(key) => {
                if self.streams.remove(key).is_none() {
                    return Err(format!("closed {key:?}, which the model does not hold"));
                }
            }
            Effect::Adopt { key, target } => match self.streams.get_mut(key) {
                Some((known, phase)) if known == target && *phase != Phase::Adopted => {
                    *phase = Phase::Adopted;
                    self.adopted += 1;
                }
                other => return Err(format!("adopted {key:?} from {other:?}")),
            },
        }
        Ok(())
    }

    /// A dial of the link on `input`: never with the token the relay refused.
    fn dialled_on(&mut self, input: Option<&Input>) -> Result<(), String> {
        if self.token.awaiting && !matches!(input, Some(Input::Token)) {
            return Err(format!("a refused token dialled again on {input:?}"));
        }
        self.token.awaiting = false;
        Ok(())
    }

    /// A refused token said, or a fresh one asked for: the next dial is the token's, not the
    /// backoff's (it doubles nothing), and a fresh one is asked once since the last up.
    fn token_effect(&mut self, effect: &Effect) -> Result<(), String> {
        if matches!(effect, Effect::RenewToken) {
            if !self.token.awaiting || std::mem::replace(&mut self.token.renewed, true) {
                return Err("a fresh token asked twice, or with no refusal".to_owned());
            }
            return Ok(());
        }
        if self.armed || self.token.awaiting {
            return Err("a refusal with no dial before it".to_owned());
        }
        self.armed = true;
        self.token.awaiting = true;
        self.said_up = false;
        self.restart_ms = None;
        self.downs += 1;
        Ok(())
    }

    /// The wait of a Down against the backoff: a restart resets it and waits the relay's time,
    /// or the first wait jittered; any other drop waits the current one jittered and doubles it.
    fn down_wait(&mut self, restart: bool, retry: u64) -> Result<(), String> {
        let told = self.restart_ms.take();
        if restart {
            if let Some(ms) = told {
                self.wait_ms = self.first_ms;
                return if retry == ms {
                    Ok(())
                } else {
                    Err(format!("a restart in {retry} ms, the relay said {ms}"))
                };
            }
            self.wait_ms = self.first_ms;
        }
        if retry * 2 < self.wait_ms || retry > self.wait_ms {
            return Err(format!("a redial in {retry} ms, the wait {}", self.wait_ms));
        }
        self.wait_ms = (self.wait_ms * 2).min(self.most_ms);
        Ok(())
    }

    /// What a stream event did to a stream the effects left alone.
    fn stream_input(
        &mut self,
        key: StreamKey,
        event: &StreamEvent,
        out: &[Effect],
    ) -> Result<(), String> {
        let Some((target, phase)) = self.streams.get(&key).cloned() else {
            return Ok(());
        };
        match (phase, event) {
            (Phase::Dialling, StreamEvent::Opened) => {
                if target == Target::Spare {
                    self.streams.insert(key, (target, Phase::Open));
                } else {
                    return Err(format!("{key:?} opened and not adopted: {out:?}"));
                }
            }
            (Phase::Dialling, StreamEvent::Failed(_) | StreamEvent::Ended) => {
                let refused = out
                    .iter()
                    .any(|effect| matches!(effect, Effect::Report(Report::Refused { .. })));
                if !refused {
                    return Err(format!("{key:?} failed unsaid"));
                }
                self.streams.remove(&key);
            }
            (Phase::Open | Phase::Adopted, StreamEvent::Ended) => {
                self.streams.remove(&key);
            }
            (Phase::Open, StreamEvent::FirstFrame) => {
                return Err(format!(
                    "the spare {key:?} took a frame and was not adopted"
                ));
            }
            _ => {}
        }
        Ok(())
    }
}
