//! What hears in these tests: the phrases a voice was given to expect are its words, and the number
//! of its samples so far what may still change. `falls` among them ends the voice at its first
//! sound; `still` is a voice that takes none.

use std::collections::BTreeMap;
use std::sync::mpsc::{Receiver, SyncSender, sync_channel};

use localixd::voice::{Say, Tell};
use localixd_contracts::ext::voice::{LanguageCode, VoiceEnd, VoicePhrase, VoiceSound};
use localixd_contracts::hearing::{Asked, Hearing, Order, Said};
use localixd_contracts::saying::{SayOrder, Saying, Spoke};
use localixd_contracts::wire::Share;

pub(crate) struct Fake {
    to: SyncSender<Order>,
    /// The voices that take no sound.
    still: Vec<u32>,
}

impl Fake {
    /// Hears on a thread of its own, as the shell's port does.
    pub(crate) fn start(say: Say) -> Self {
        let (to, orders) = sync_channel(1000);
        let thread = std::thread::Builder::new().name("fake-voice".to_owned());
        thread.spawn(move || hear(&orders, &say)).unwrap();
        Self {
            to,
            still: Vec::new(),
        }
    }
}

fn has(asked: &Asked, word: &str) -> bool {
    asked.phrases.iter().any(|phrase| phrase.as_str() == word)
}

impl Hearing for Fake {
    fn order(&mut self, order: Order) -> Result<(), VoiceEnd> {
        match &order {
            Order::Start(asked) if has(asked, "still") => self.still.push(asked.voice),
            Order::Sound { voice, .. } if self.still.contains(voice) => {
                return Err(VoiceEnd::Broken);
            }
            Order::Start(_)
            | Order::Sound { .. }
            | Order::Finish(_)
            | Order::Cancel(_)
            | Order::LetGo => {}
        }
        match self.to.send(order) {
            Ok(()) => Ok(()),
            Err(_) => Err(VoiceEnd::Broken),
        }
    }
}

fn hear(orders: &Receiver<Order>, say: &Say) {
    let mut voices: BTreeMap<u32, (Asked, usize)> = BTreeMap::new();
    while let Ok(order) = orders.recv() {
        match order {
            Order::Start(asked) => {
                voices.insert(asked.voice, (asked, 0));
            }
            Order::Sound { voice, samples } => {
                let Some((asked, came)) = voices.get_mut(&voice) else {
                    continue;
                };
                *came += samples.as_bytes().len() / 2;
                say(if has(asked, "falls") {
                    let why = VoiceEnd::NoMicrophone;
                    Said::Ended { voice, why }
                } else {
                    Said::Heard {
                        voice,
                        settled: words(asked),
                        open: came.to_string(),
                        level: Share::capped(0.5),
                        language: asked.languages.first().map(|spoken| spoken.code.clone()),
                        done: None,
                    }
                });
            }
            Order::Finish(voice) => {
                if let Some((asked, came)) = voices.remove(&voice) {
                    say(Said::Finished {
                        voice,
                        text: format!("{} {came}", words(&asked)),
                        language: asked.languages.first().map(|spoken| spoken.code.clone()),
                    });
                }
            }
            Order::Cancel(voice) => {
                voices.remove(&voice);
            }
            Order::LetGo => {}
        }
    }
}

fn words(asked: &Asked) -> String {
    let phrases = asked.phrases.iter().map(VoicePhrase::as_str);
    phrases.collect::<Vec<_>>().join(" ")
}

/// What speaks in these tests: a text's own bytes are its sound.
pub(crate) struct Parrot(pub(crate) Tell);

impl Saying for Parrot {
    fn languages(&self) -> Vec<LanguageCode> {
        vec!["en".to_owned().try_into().unwrap()]
    }

    fn order(&mut self, order: SayOrder) -> Result<(), VoiceEnd> {
        let SayOrder::Say(text) = order else {
            return Ok(());
        };
        if text.words == "mute" {
            return Err(VoiceEnd::Broken);
        }
        let voice = text.voice;
        let samples = VoiceSound::from(text.words.into_bytes());
        // As from a thread that may wait: this one is the runtime's.
        std::thread::scope(|scope| {
            scope.spawn(|| {
                (self.0)(Spoke::Sound { voice, samples });
                (self.0)(Spoke::Over { voice, why: None });
            });
        });
        Ok(())
    }
}
