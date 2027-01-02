//! The core with one pack of languages here and one to bring, the shell's part played by hand.

use std::collections::BTreeMap;
use std::fmt::Write as _;

use localixd_contracts::access::{Decision, Decisions, DeviceGrant};
use localixd_contracts::ext::voice::{LanguageCode, VoiceLanguage, VoicePackId};
use localixd_contracts::frame::{Inbound, ReqId, ToClient};
use localixd_contracts::hearing::{Order, Said};
use localixd_contracts::ids::DeviceId;
use localixd_contracts::time::Now;
use localixd_contracts::wire::Share;
use localixd_core::{
    Boot, Came, ClientEvent, ConnId, Core, Effect, Input, VoiceCall, VoiceEvent, VoiceFound,
    VoicePackFound, VoicePiece,
};
use serde_json::{Value, json};

/// A connection's answer, or the code and data it was refused with.
pub(crate) type Answered = Result<Value, (i32, Value)>;

pub(crate) struct Rig {
    pub(crate) core: Core,
    pub(crate) now: u64,
    reqs: u64,
    pub(crate) answers: BTreeMap<ReqId, Answered>,
    /// What each connection was told, by the method's last word.
    pub(crate) told: Vec<(ConnId, String, Value)>,
    /// What the shell was asked and the test has not looked at.
    pub(crate) asked: Vec<VoiceCall>,
    /// Every line of the log, as it is written.
    pub(crate) log: String,
}

fn pack(id: &str, codes: &[(&str, &str)], here: bool) -> VoicePackFound {
    let languages = codes.iter().map(|(code, name)| VoiceLanguage {
        code: LanguageCode::try_from((*code).to_owned()).unwrap(),
        name: (*name).to_owned(),
    });
    VoicePackFound {
        id: VoicePackId::try_from(id.to_owned()).unwrap(),
        languages: languages.collect(),
        ends: BTreeMap::from([(LanguageCode::try_from("es".to_owned()).unwrap(), 85)]),
        size: 90,
        here,
    }
}

/// English and Spanish here, Russian to bring; the files every pack needs here or not.
pub(crate) fn found(shared: Option<VoicePiece>, languages: &[&str]) -> VoiceFound {
    VoiceFound {
        shared,
        packs: vec![
            pack("en-es", &[("en", "English"), ("es", "Spanish")], true),
            pack("ru", &[("ru", "Russian")], false),
        ],
        languages: (languages.iter())
            .map(|code| LanguageCode::try_from((*code).to_owned()).unwrap())
            .collect(),
        microphone: true,
        speech: None,
        hears: None,
    }
}

impl Rig {
    /// Everything here, English chosen, one client at this machine.
    pub(crate) fn ready() -> (Self, ConnId) {
        Self::with(found(Some(VoicePiece::Here), &["en"]))
    }

    pub(crate) fn with(found: VoiceFound) -> (Self, ConnId) {
        let boot = Boot {
            version: "9.9.9".to_owned(),
            harnesses: Vec::new(),
            default_harness: None,
            harness_idle_ms: localixd_core::harnesses::IDLE_MS,
            seed: 3,
            wall_ms: 1_764_288_000_000,
            access: localixd_core::access::Settings::default(),
            facts: BTreeMap::new(),
            learn_in: None,
            limits: BTreeMap::new(),
            rules: BTreeMap::new(),
            listed: Vec::new(),
            leftover: Vec::new(),
            asides: Vec::new(),
        };
        let mut rig = Self {
            core: Core::new(boot).with_voice(found),
            now: 9,
            reqs: 0,
            answers: BTreeMap::new(),
            told: Vec::new(),
            asked: Vec::new(),
            log: String::new(),
        };
        let here = rig.client(1, DeviceGrant::owner());
        (rig, here)
    }

    pub(crate) fn feed(&mut self, input: Input) {
        for effect in self.core.on(Now::from_millis(self.now), input) {
            match effect {
                Effect::Voice(call) => self.asked.push(call),
                Effect::Log(line) => writeln!(self.log, "{line:?}").unwrap(),
                Effect::Client(_, ToClient::Answer { req, result }) => {
                    let result = result.map(|json| json.value()).map_err(|error| {
                        let said = serde_json::to_value(&error).unwrap();
                        (i32::from(error.code), said["data"].clone())
                    });
                    self.answers.insert(req, result);
                }
                Effect::Client(conn, ToClient::Notify { method, params }) => {
                    if let Some(word) = method.strip_prefix("_ai.localix/voice/") {
                        self.told.push((conn, word.to_owned(), params.value()));
                    }
                }
                Effect::Client(_, ToClient::Ask { .. } | ToClient::Withdraw(_))
                | Effect::CloseClient(_)
                | Effect::Spawn(_)
                | Effect::Harness(..)
                | Effect::Stop(_)
                | Effect::Store(..)
                | Effect::Read(..)
                | Effect::Git(..)
                | Effect::Watch(_)
                | Effect::Listing(_)
                | Effect::Exit
                | Effect::Devices(..)
                | Effect::Account(..)
                | Effect::Screens(..)
                | Effect::Terminal(_)
                | Effect::Computer(_)
                | Effect::Mcp(..)
                | Effect::FollowLog(_) => {}
            }
        }
    }

    /// The device `device`, whose decisions are all allow but what `decide` changes.
    pub(crate) fn grant(
        device: DeviceId,
        decide: impl FnOnce(Decisions) -> Decisions,
    ) -> DeviceGrant {
        DeviceGrant {
            device,
            decisions: decide(Decisions::all(Decision::Allow)),
            ..DeviceGrant::owner()
        }
    }

    pub(crate) fn client(&mut self, conn: u64, grant: DeviceGrant) -> ConnId {
        self.comes(conn, grant, Came::Here)
    }

    /// A client that came as `came`.
    pub(crate) fn comes(&mut self, conn: u64, grant: DeviceGrant, came: Came) -> ConnId {
        let conn = ConnId::new(conn);
        self.feed(Input::Client(
            conn,
            ClientEvent::Opened(Box::new(grant), came),
        ));
        let caps = json!({ "_meta": localixd_contracts::meta::advertisement() });
        let hello = json!({ "protocolVersion": 2, "capabilities": caps,
                            "info": { "name": "t", "version": "0" } });
        let said = self.call(conn, "initialize", hello);
        self.answers.remove(&said).unwrap().unwrap();
        conn
    }

    pub(crate) fn close(&mut self, conn: ConnId) {
        self.feed(Input::from_client(conn, Inbound::Closed));
    }

    fn call(&mut self, conn: ConnId, method: &str, params: Value) -> ReqId {
        self.reqs += 1;
        let req = ReqId::new(self.reqs);
        let frame = Inbound::Request {
            req,
            method: method.to_owned(),
            params,
        };
        self.feed(Input::from_client(conn, frame));
        req
    }

    /// A call that waits.
    pub(crate) fn ask(&mut self, conn: ConnId, what: &str, params: Value) -> ReqId {
        self.call(conn, &format!("_ai.localix/voice/{what}"), params)
    }

    /// A call answered at once.
    pub(crate) fn done(&mut self, conn: ConnId, what: &str, params: Value) -> Answered {
        let req = self.ask(conn, what, params);
        self.answers.remove(&req).unwrap()
    }

    pub(crate) fn begin(&mut self, conn: ConnId) -> String {
        let begun = self.done(conn, "start", json!({ "source": "client" }));
        begun.unwrap()["voice"].as_str().unwrap().to_owned()
    }

    pub(crate) fn audio(&mut self, conn: ConnId, voice: &str, data: &str) {
        let frame = Inbound::Notification {
            method: "_ai.localix/voice/audio".to_owned(),
            params: json!({ "voice": voice, "data": data }),
        };
        self.feed(Input::from_client(conn, frame));
    }

    /// The shell's word.
    pub(crate) fn shell(&mut self, event: VoiceEvent) {
        self.feed(Input::Voice(event));
    }

    /// What was asked of what hears and the test has not looked at.
    pub(crate) fn ordered(&mut self) -> Vec<Order> {
        let asked = std::mem::take(&mut self.asked).into_iter();
        asked
            .filter_map(|call| match call {
                VoiceCall::Hear(order) => Some(order),
                VoiceCall::Bring { .. }
                | VoiceCall::Drop(_)
                | VoiceCall::Keep(_)
                | VoiceCall::Say(_) => None,
            })
            .collect()
    }

    /// The word of what hears.
    pub(crate) fn says(&mut self, said: Said) {
        self.shell(VoiceEvent::Said(said));
    }

    /// The words of a voice so far.
    pub(crate) fn heard(&mut self, voice: u32, settled: &str) {
        self.says(Said::Heard {
            voice,
            settled: settled.to_owned(),
            open: String::new(),
            level: Share::capped(0.5),
            language: None,
            done: None,
        });
    }

    /// A voice's final words.
    pub(crate) fn finished(&mut self, voice: u32, text: &str) {
        self.says(Said::Finished {
            voice,
            text: text.to_owned(),
            language: Some(LanguageCode::try_from("en".to_owned()).unwrap()),
        });
    }

    /// The clock goes on, and what came due is due.
    pub(crate) fn pass(&mut self, ms: u64) {
        self.now += ms;
        while (self.core.next_due()).is_some_and(|due| due.as_millis() <= self.now) {
            self.feed(Input::Due);
        }
    }

    /// Fails when the shell was asked anything the test has not looked at.
    #[track_caller]
    pub(crate) fn nothing_asked(&self) {
        assert_eq!(self.asked, Vec::new());
    }

    /// Fails when anyone was told anything of voices the test has not looked at.
    #[track_caller]
    pub(crate) fn nothing_told(&self) {
        assert_eq!(self.told, Vec::new());
    }

    /// Why each voice `conn` was told of ended.
    pub(crate) fn ended(&self, conn: ConnId) -> Vec<String> {
        let told = self.told.iter();
        told.filter(|(to, word, _)| *to == conn && word == "ended")
            .map(|(_, _, said)| said["why"].as_str().unwrap().to_owned())
            .collect()
    }

    pub(crate) fn state(&mut self, conn: ConnId) -> Value {
        self.done(conn, "read", json!({})).unwrap()
    }
}

/// The number what hears knows a voice by, from its start.
pub(crate) fn number(ordered: &[Order]) -> u32 {
    let started = ordered.iter().find_map(|order| match order {
        Order::Start(asked) => Some(asked.voice),
        Order::Sound { .. } | Order::Finish(_) | Order::Cancel(_) | Order::LetGo => None,
    });
    started.unwrap()
}

/// A paired device's name.
pub(crate) fn named(device: &str) -> DeviceId {
    DeviceId::try_from(device.to_owned()).unwrap()
}
