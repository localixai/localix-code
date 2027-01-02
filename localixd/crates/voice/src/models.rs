//! The models in the daemon's folder: each read by the first voice that needs it, the others that
//! need it waiting for that one read, and shared until they are let go. The shelf has one owner and
//! no lock: a voice is given its places on it, and what they hold lives as long as either (P2).

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::{Arc, OnceLock};

use localixd_contracts::hearing::Spoken;
use localixd_nets::files::{Files, Source};
use localixd_nets::packed::Held;

use crate::fault::Fell;
use crate::language::Languages;
use crate::pauses::Pauses;
use crate::talk::Pack;

/// What tells speech from silence.
const PAUSES: &str = "silero_vad.onnx";
/// What tells one language from another.
const LANGUAGES: &str = "tinylid.bin";

/// A model's place: empty until it is read, then the model or why it could not be.
type Place<T> = Arc<OnceLock<Result<T, String>>>;

/// What is asked before a language's own pack is.
pub(crate) struct Listener {
    /// Tells speech from noise.
    pub(crate) speech: Pauses,
    /// Tells which language speech is in, given nothing else.
    pub(crate) languages: Languages,
}

/// The places of the models one voice needs.
#[derive(Clone)]
pub(crate) struct Models {
    files: Arc<dyn Files>,
    listener: Place<Listener>,
    /// By their files' names.
    packs: BTreeMap<String, Place<Pack>>,
}

fn read<T>(place: &Place<T>, model: impl FnOnce() -> Result<T, String>) -> Result<&T, Fell> {
    place
        .get_or_init(model)
        .as_ref()
        .map_err(|why| Fell::broken(why.as_str()))
}

impl Models {
    /// None of them read yet, and no pack among them.
    pub(crate) fn new(files: Arc<dyn Files>) -> Self {
        Self {
            files,
            listener: Place::default(),
            packs: BTreeMap::new(),
        }
    }

    /// Opens the file of each that nobody has read yet: a voice hears with what there was as it began, though its language is
    /// taken away before it is known which that is. One that is not there is missed by whoever needs it.
    pub(crate) fn leased(self) -> Leased {
        let away = |empty: bool, name: &str| {
            let file = empty.then(|| self.open(name).ok()).flatten();
            file.map(|file| (name.to_owned(), file))
        };
        let listens = self.listener.get().is_none();
        let packs = self.packs.iter();
        let packs = packs.map(|(name, place)| (place.get().is_none(), name.as_str()));
        let all = [(listens, PAUSES), (listens, LANGUAGES)].into_iter();
        let open = all
            .chain(packs)
            .filter_map(|(empty, name)| away(empty, name));
        let open = RefCell::new(open.collect());
        Leased { models: self, open }
    }

    fn open(&self, name: &str) -> Result<Source, String> {
        let plain = Path::new(name);
        if plain.file_name() != Some(plain.as_os_str()) {
            return Err("a model's name is a file's name alone".to_owned());
        }
        self.files.open(name).map_err(|error| error.to_string())
    }
}

/// The models of a voice that is heard, and the files of those it may still have to read.
pub(crate) struct Leased {
    models: Models,
    open: RefCell<BTreeMap<String, Source>>,
}

impl Leased {
    /// What `of` makes of the file `name`; whoever keeps it is told where that is nothing.
    fn file<T, E: ToString>(
        &self,
        name: &str,
        of: impl FnOnce(Source) -> Result<T, E>,
    ) -> Result<T, String> {
        let open = self.open.borrow_mut().remove(name);
        let source = open.map_or_else(|| self.models.open(name), Ok);
        let made = source.and_then(|source| of(source).map_err(|error| error.to_string()));
        made.map_err(|error| {
            self.models.files.damaged(name);
            format!("{name}: {error}")
        })
    }

    /// What tells which language is spoken, and speech from noise.
    pub(crate) fn listener(&self) -> Result<&Listener, Fell> {
        read(&self.models.listener, || {
            let speech = self.file(PAUSES, |source| {
                let bytes = source.whole().map_err(|error| error.to_string())?;
                Pauses::read(&bytes).map_err(|error| error.to_string())
            });
            let languages = self.file(LANGUAGES, |source| {
                let held = Held::read(source.bytes, source.long);
                let held = held.map_err(|error| error.to_string())?;
                Languages::read(&held).map_err(|error| error.to_string())
            });
            Ok(Listener {
                speech: speech?,
                languages: languages?,
            })
        })
    }

    /// The pack a language is heard with.
    pub(crate) fn pack(&self, spoken: &Spoken) -> Result<&Pack, Fell> {
        let place = self.models.packs.get(&spoken.file);
        let place = place.ok_or_else(|| Fell::broken("a language with no model"))?;
        read(place, || self.file(&spoken.file, Pack::open))
    }
}

/// Every model in memory.
pub(crate) struct Shelf(Models);

/// Empties a place whose model could not be read, so that the next voice tries again.
fn renew<T>(place: &mut Place<T>) {
    if matches!(place.get(), Some(Err(_))) {
        *place = Place::default();
    }
}

impl Shelf {
    /// Over `files`; nothing is read yet.
    pub(crate) fn new(files: Arc<dyn Files>) -> Self {
        Self(Models::new(files))
    }

    /// The places of what `languages` need.
    pub(crate) fn places(&mut self, languages: &[Spoken]) -> Models {
        renew(&mut self.0.listener);
        let needed = languages.iter().map(|spoken| {
            let place = self.0.packs.entry(spoken.file.clone()).or_default();
            renew(place);
            (spoken.file.clone(), Arc::clone(place))
        });
        let packs = needed.collect();
        Models {
            files: Arc::clone(&self.0.files),
            listener: Arc::clone(&self.0.listener),
            packs,
        }
    }

    /// Lets go of every model; a voice heard still keeps its own until its end.
    pub(crate) fn let_go(&mut self) {
        *self = Self::new(Arc::clone(&self.0.files));
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::{SyncSender, sync_channel};

    use super::*;

    /// Files of which each is there and none is a model.
    struct Spoilt(SyncSender<String>);

    impl Files for Spoilt {
        fn open(&self, _: &str) -> std::io::Result<Source> {
            Ok(Source {
                bytes: Box::new(&b"no model"[..]),
                long: 8,
            })
        }

        fn damaged(&self, name: &str) {
            self.0.send(name.to_owned()).unwrap();
        }
    }

    #[test]
    fn whoever_keeps_the_files_is_told_which_was_no_model_and_once() {
        let (say, spoilt) = sync_channel(10);
        let mut shelf = Shelf::new(Arc::new(Spoilt(say)));
        let spoken = Spoken {
            code: "fr".to_owned().try_into().unwrap(),
            file: "fr.tzf".to_owned(),
            ends: None,
        };
        let models = shelf.places(std::slice::from_ref(&spoken)).leased();
        for _ in 0..2 {
            let why = models.pack(&spoken).unwrap_err().said.unwrap();
            assert!(why.starts_with("fr.tzf: "), "{why}");
            assert!(models.listener().is_err());
        }
        let told: Vec<String> = spoilt.try_iter().collect();
        assert_eq!(told, ["fr.tzf", PAUSES, LANGUAGES]);
    }
}
