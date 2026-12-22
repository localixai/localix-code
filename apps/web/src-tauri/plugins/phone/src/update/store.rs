//! What the process knows of updates between looks: the manifest the phone holds (checked when it
//! was read, kept in `u/manifest.json` with its signature and checked again when the app starts)
//! and whether servers update on their own. Taking a manifest makes the process take its pins
//! ([`pins::adopt`]), so new servers, labels and the prepared system follow it.

use std::fs;
use std::io;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, RwLock};

use super::manifest::{self, Manifest, Phone as _};
use super::record::Record;
use super::trust;
use crate::local::pins;
use crate::local::servers::write_whole;

static MANIFEST: RwLock<Option<Arc<Manifest>>> = RwLock::new(None);
static AUTO: AtomicBool = AtomicBool::new(true);

/// The manifest the phone holds, if it holds one.
pub fn manifest() -> Option<Arc<Manifest>> {
    MANIFEST
        .read()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .clone()
}

/// Whether servers bring updates in on their own.
pub fn auto() -> bool {
    AUTO.load(Ordering::Relaxed)
}

/// Sets whether servers bring updates in on their own, and keeps it in `dir`.
pub fn set_auto(dir: &Path, on: bool) -> io::Result<()> {
    AUTO.store(on, Ordering::Relaxed);
    let mut record = Record::read(dir);
    record.auto = on;
    record.write(dir)
}

/// Takes a checked manifest for the process: it and its pins.
pub fn hold(manifest: Manifest) {
    pins::adopt(&manifest.pins());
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

/// At the app's start: the setting and the manifest kept in `dir`, checked again by the release
/// key; a kept one that no longer checks is left out.
pub fn load(dir: &Path) {
    AUTO.store(Record::read(dir).auto, Ordering::Relaxed);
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
    use crate::local::scratch::Scratch;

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
