//! The nets that hear: what turns sound into what is written of it, computed here from the files of their makers
//! (`net/file.rs`), over the products and curves the net that speaks is computed with (`localixd-nets`). It has no program
//! of others inside, so it goes wherever the daemon does.
//!
//! A sound is made a picture of its pitches ([`spectrum`]), the picture is read by one of two nets, whichever the file holds
//! ([`Reader`]), and what they made of each twenty-fifth of a second is what words are looked for in (`crate::search`). All
//! of a sentence is read each time, what comes after a word with what came before it: that is what the nets write best from,
//! and on one core it takes some thousandths of a second for a second of speech.

mod attention;
mod conv;
mod file;
mod front;
mod layer;
mod parts;
mod spectrum;
mod zap;
mod zip;

#[cfg(test)]
pub(crate) use file::tests::made;
pub(crate) use file::{Damaged, File};
pub(crate) use parts::{Through, Weights};
pub(crate) use spectrum::{BINS, Spectrum};
pub(crate) use zap::Zap;
pub(crate) use zip::Zip;

/// The net a pack holds, whichever of the two it is.
#[derive(Debug, Clone)]
pub(crate) enum Reader {
    /// The older.
    Zip(Zip),
    /// The newer.
    Zap(Zap),
}

impl Reader {
    /// Reads the net of a pack.
    pub(crate) fn read(file: &File) -> Result<Self, Damaged> {
        match file.text("arch") {
            None => Zip::read(file).map(Self::Zip),
            Some("zapformer") => Zap::read(file).map(Self::Zap),
            Some(_) => Err("a net this localixd does not know".into()),
        }
    }

    /// How wide a row comes out.
    pub(crate) fn wide(&self) -> usize {
        match self {
            Self::Zip(net) => net.wide(),
            Self::Zap(net) => net.wide(),
        }
    }

    /// A row for each twenty-fifth of a second of `picture`, heard in the language `language`; none of one too short.
    pub(crate) fn of(&self, picture: &[f32], language: usize) -> Vec<f32> {
        match self {
            Self::Zip(net) => net.of(picture, language),
            Self::Zap(net) => net.of(picture, language),
        }
    }
}
