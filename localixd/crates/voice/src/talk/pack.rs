//! A pack of languages in memory, shared by every voice that is heard with it.

use localixd_nets::files::Source;

use crate::net::{Damaged, File, Reader, Spectrum};

/// A pack that is ready to hear with.
#[derive(Debug)]
pub(crate) struct Pack {
    pub(super) file: File,
    pub(super) net: Reader,
    pub(super) spectrum: Spectrum,
    /// How likely a sound is to be speech as it begins, and while it goes on.
    pub(super) speech: [f32; 2],
}

impl Pack {
    /// Reads it from its file.
    pub(crate) fn open(source: Source) -> Result<Self, Damaged> {
        let file = File::open(source)?;
        let of = |name: &str, usual: f32| match file.text(name).map(str::parse) {
            None => Ok(usual),
            Some(Ok(is)) if (0.0..1.0).contains(&is) => Ok(is),
            Some(_) => Err(Damaged::from("how likely speech is")),
        };
        Ok(Self {
            net: Reader::read(&file)?,
            spectrum: Spectrum::default(),
            speech: [of("vad_on", 0.5)?, of("vad_off", 0.35)?],
            file,
        })
    }
}
