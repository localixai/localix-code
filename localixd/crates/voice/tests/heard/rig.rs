//! What the tests of hearing hear with: voices over a folder of models, the sentences, and what is said of each.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, sync_channel};
use std::time::Duration;

use localixd_contracts::ext::voice::{LanguageCode, VoiceSource};
use localixd_contracts::hearing::{Asked, Hearing as _, Order, Said, Spoken};
use localixd_voice::Voices;

/// Far longer than any word takes, on a busy machine and with nothing optimised.
pub(crate) const WITHIN: Duration = Duration::from_secs(120);
/// What hears English, Russian and Ukrainian.
pub(crate) const PACK: &str = "en-ru-uk.tzf";

/// Voices as the shell has them, and what they say.
pub(crate) struct Rig {
    pub(crate) voices: Voices,
    pub(crate) said: Receiver<Said>,
    pub(crate) trouble: Receiver<String>,
}

/// The files, where they are.
pub(crate) fn files() -> Option<PathBuf> {
    let files = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/voice-files");
    let here = files.join(PACK).is_file();
    if !here {
        eprintln!("left out: no models here (scripts/voice-files brings them)");
    }
    here.then_some(files)
}

/// A sentence as its bytes.
pub(crate) fn sentence(files: &Path, name: &str) -> Vec<u8> {
    std::fs::read(files.join(format!("{name}.pcm"))).unwrap()
}

/// A voice in one of `codes`, heard with `file`.
pub(crate) fn asked(voice: u32, codes: &[&str], file: &str) -> Order {
    let languages = codes.iter().map(|code| Spoken {
        code: LanguageCode::try_from((*code).to_owned()).unwrap(),
        file: file.to_owned(),
        ends: Some(70),
    });
    Order::Start(Asked {
        voice,
        source: VoiceSource::Client,
        languages: languages.collect(),
        phrases: Vec::new(),
    })
}

/// One that is likely to say one of `phrases`, as to a question.
pub(crate) fn expecting(voice: u32, codes: &[&str], phrases: &[&str]) -> Order {
    let Order::Start(mut start) = asked(voice, codes, PACK) else {
        panic!("a voice begins")
    };
    let phrases = phrases.iter().map(|said| (*said).to_owned().try_into());
    start.phrases = phrases.collect::<Result<_, _>>().unwrap();
    Order::Start(start)
}

/// Whose word it is.
pub(crate) const fn of(said: &Said) -> u32 {
    match said {
        Said::Heard { voice, .. } | Said::Finished { voice, .. } | Said::Ended { voice, .. } => {
            *voice
        }
    }
}

impl Rig {
    /// One whose files are in `folder`.
    pub(crate) fn over(folder: &Path) -> Self {
        Self::taken(folder, 10_000)
    }

    /// One whose voices wait once `most` of what they said was not taken.
    pub(crate) fn taken(folder: &Path, most: usize) -> Self {
        let (say, said) = sync_channel(most);
        let (tell, trouble) = sync_channel(100);
        let voices = Voices::new(
            folder.to_owned(),
            move |said| drop(say.send(said)),
            move |trouble| drop(tell.send(trouble)),
        );
        Self {
            voices,
            said,
            trouble,
        }
    }

    pub(crate) fn order(&mut self, order: Order) {
        self.voices.order(order).unwrap();
    }

    /// Gives a voice its sound a tenth of a second at a time, as a client does.
    pub(crate) fn sound(&mut self, voice: u32, sound: &[u8]) {
        for part in sound.chunks(3_200) {
            let samples = part.to_vec().into();
            self.order(Order::Sound { voice, samples });
        }
    }

    /// The last word on `voice`, and every one before it.
    pub(crate) fn last(&self, voice: u32) -> (Said, Vec<Said>) {
        let mut before = Vec::new();
        loop {
            let said = self.said.recv_timeout(WITHIN).unwrap();
            if of(&said) != voice {
                continue;
            }
            match said {
                Said::Heard { .. } => before.push(said),
                Said::Finished { .. } | Said::Ended { .. } => return (said, before),
            }
        }
    }

    /// The text of `voice` and the language it was heard in.
    pub(crate) fn finished(&self, voice: u32) -> (String, Option<String>) {
        match self.last(voice).0 {
            Said::Finished { text, language, .. } => {
                (text, language.map(|code| code.as_str().to_owned()))
            }
            other @ (Said::Heard { .. } | Said::Ended { .. }) => panic!("{other:?}"),
        }
    }
}
