//! Where the files of a voice are, as a port: who reads one need not know what makes sure that it is as it was installed.

use std::io::{self, Read};
use std::path::PathBuf;

/// A file that is open. One that is deleted after that is read to its end all the same.
pub struct Source {
    /// Its bytes. An error among them may be that they are not the ones that were installed: nothing of it is used then.
    pub bytes: Box<dyn Read + Send>,
    /// How many there are.
    pub long: usize,
}

impl std::fmt::Debug for Source {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "Source({})", self.long)
    }
}

impl Source {
    /// All of it.
    ///
    /// # Errors
    /// What reading it fails with.
    pub fn whole(mut self) -> io::Result<Vec<u8>> {
        let mut all = Vec::with_capacity(self.long);
        self.bytes.read_to_end(&mut all)?;
        Ok(all)
    }
}

/// The files, by their plain names.
pub trait Files: Send + Sync {
    /// Opens one.
    ///
    /// # Errors
    /// When it is not there, or is seen at once not to be as it was installed.
    fn open(&self, name: &str) -> io::Result<Source>;

    /// One could not be read, or was no such file as it should be: whoever keeps them may look at it.
    fn damaged(&self, name: &str);
}

/// A folder nobody keeps: each file is taken as it is.
impl Files for PathBuf {
    fn open(&self, name: &str) -> io::Result<Source> {
        let file = std::fs::File::open(self.join(name))?;
        let long = usize::try_from(file.metadata()?.len()).map_err(io::Error::other)?;
        Ok(Source {
            bytes: Box::new(file),
            long,
        })
    }

    fn damaged(&self, _: &str) {}
}
