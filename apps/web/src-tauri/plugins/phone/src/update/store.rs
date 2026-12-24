//! The manifest the phone holds between looks: checked when it was read, kept in `u/manifest.json`
//! with its signature and checked again when the app starts.

use std::fs;
use std::io;
use std::path::Path;
use std::sync::{Arc, RwLock};

use super::manifest::{self, Manifest};
use super::trust;
use crate::whole::write_whole;

static MANIFEST: RwLock<Option<Arc<Manifest>>> = RwLock::new(None);

/// The manifest the phone holds, if it holds one.
pub fn manifest() -> Option<Arc<Manifest>> {
    MANIFEST
        .read()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .clone()
}

/// Takes a checked manifest for the process.
pub fn hold(manifest: Manifest) {
    *MANIFEST
        .write()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = Some(Arc::new(manifest));
}

/// Keeps a checked manifest's bytes and signature in `dir`, so the next run has it at once.
pub fn keep(dir: &Path, bytes: &[u8], sig: &str) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    for (name, body) in [
        ("manifest.json", bytes),
        ("manifest.json.sig", sig.as_bytes()),
    ] {
        write_whole(&dir.join(name), body, false)?;
    }
    Ok(())
}

/// At the app's start: the manifest kept in `dir`, checked again by the release key; a kept one that
/// no longer checks is left out.
pub fn load(dir: &Path) {
    let (Ok(bytes), Ok(sig)) = (
        fs::read(dir.join("manifest.json")),
        fs::read_to_string(dir.join("manifest.json.sig")),
    ) else {
        return;
    };
    if let Ok(manifest) =
        manifest::decode(&bytes, &sig, trust::RELEASE_KEY, trust::TEST_BUILD, None)
    {
        hold(manifest);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scratch::Scratch;

    #[test]
    fn a_kept_manifest_and_its_signature_lie_there_whole_and_alone() -> io::Result<()> {
        let scratch = Scratch::new("update-store")?;
        let dir = scratch.path().join("u");
        keep(&dir, b"first", "its signature")?;
        keep(&dir, b"second", "its own")?;
        assert_eq!(fs::read(dir.join("manifest.json"))?, b"second");
        assert_eq!(fs::read(dir.join("manifest.json.sig"))?, b"its own");
        assert_eq!(fs::read_dir(&dir)?.count(), 2, "nothing half written stays");
        Ok(())
    }
}
