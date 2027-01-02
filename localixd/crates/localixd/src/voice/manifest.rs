//! The list of what there is to speak with (`manifest.json`): the files every pack needs and the
//! packs of languages; and what the machine speaks with. Each is an address that never changes, its size and its SHA-256, the
//! digest of what comes: gzipped, where the address ends so. All of it is where its authors have it, and this product gives out
//! no copy of its own; a net that is large there is made small here (`Shared::bits`).

use std::collections::BTreeMap;

use localixd_contracts::ext::speech::VoiceModel;
use localixd_contracts::ext::voice::{LanguageCode, VoiceLanguage, VoicePackId};
use localixd_registry::entry::Sha256;
use serde::{Deserialize, Deserializer};

/// How many bits a number of a net is kept in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub(super) enum Bits {
    /// Four.
    Four,
    /// Eight.
    Eight,
}

/// Something to download.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub(super) struct Release {
    pub(super) url: String,
    /// The bytes that come.
    pub(super) size: u64,
    #[serde(deserialize_with = "digest")]
    pub(super) sha256: Sha256,
}

/// A file every pack needs.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub(super) struct Shared {
    /// Its name in the folder.
    #[serde(deserialize_with = "plain_name")]
    pub(super) file: String,
    #[serde(flatten)]
    pub(super) release: Release,
    /// A net kept in so few bits a number (`localixd_speech::pack`); none, the file as it came.
    #[serde(default)]
    pub(super) bits: Option<Bits>,
}

/// A pack of languages; in the folder it is `<id>.tzf`.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub(super) struct Pack {
    pub(super) id: VoicePackId,
    pub(super) languages: Vec<VoiceLanguage>,
    /// The per cent from which its word that somebody has finished is taken, for each language it was measured in
    /// (`benches/results/2026-12-31-hearing.md`).
    #[serde(default)]
    pub(super) ends: BTreeMap<LanguageCode, u8>,
    #[serde(flatten)]
    pub(super) release: Release,
}

impl Pack {
    /// Its file's name in the folder.
    pub(super) fn file(&self) -> String {
        format!("{}.tzf", self.id)
    }
}

/// The whole list.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Manifest {
    pub(super) shared: Vec<Shared>,
    pub(super) packs: Vec<Pack>,
    /// What the machine speaks with, all of it one download; none, there is no speaking.
    #[serde(default)]
    pub(super) speech: Vec<Shared>,
    /// What the packs are of, and what `speech` is.
    #[serde(default)]
    pub(super) hears: Option<VoiceModel>,
    #[serde(default)]
    pub(super) speaks: Option<VoiceModel>,
}

fn digest<'de, D: Deserializer<'de>>(from: D) -> Result<Sha256, D::Error> {
    let text = String::deserialize(from)?;
    Sha256::parse(&text).ok_or_else(|| serde::de::Error::custom("not a SHA-256"))
}

/// A name that is one plain part of a path, on every system.
fn plain_name<'de, D: Deserializer<'de>>(from: D) -> Result<String, D::Error> {
    let name = String::deserialize(from)?;
    let plain = !name.starts_with('.')
        && !name.is_empty()
        && (name.bytes()).all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte));
    if plain {
        Ok(name)
    } else {
        Err(serde::de::Error::custom("not a plain file name"))
    }
}

impl Manifest {
    /// The list as it is written.
    ///
    /// # Errors
    /// Why it does not read, which a test holds this build's own from.
    pub(super) fn parse(text: &str) -> Result<Self, String> {
        serde_json::from_str(text).map_err(|error| error.to_string())
    }
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;

    #[test]
    fn this_builds_list_reads_and_names_each_file_and_language_once() {
        let list = Manifest::parse(super::super::LIST).unwrap();
        let single = || list.shared.iter().chain(&list.speech);
        let releases = (single().map(|shared| &shared.release))
            .chain(list.packs.iter().map(|pack| &pack.release));
        // From its makers' own page, and nowhere else.
        let pages = [&list.hears, &list.speaks].map(|model| model.as_ref().unwrap().page.as_str());
        for release in releases {
            let from = |page: &&str| release.url.starts_with(page);
            assert!(pages.iter().any(from), "{}", release.url);
            assert!(release.size > 0, "{}", release.url);
        }
        let shared = single().map(|shared| shared.file.clone());
        let files: Vec<String> = shared.chain(list.packs.iter().map(Pack::file)).collect();
        let distinct: BTreeSet<&String> = files.iter().collect();
        assert_eq!(distinct.len(), files.len());
        for pack in &list.packs {
            let codes = pack.languages.iter().map(|language| language.code.as_str());
            let codes: Vec<&str> = codes.collect();
            assert_eq!(
                pack.id.as_str(),
                codes.join("-"),
                "a pack is named by its languages"
            );
            for (code, from) in &pack.ends {
                assert!(codes.contains(&code.as_str()), "{}: {code:?}", pack.id);
                assert!((1..100).contains(from), "{}: {from}", pack.id);
            }
        }
        // What `localixd-voice` opens beside a pack.
        assert!(files.contains(&"silero_vad.onnx".to_owned()));
        assert!(files.contains(&"tinylid.bin".to_owned()));
    }

    #[test]
    fn a_name_that_leaves_the_folder_is_no_list() {
        for name in ["../x", "/x", "a/b", ".kept", ""] {
            let list = format!(
                r#"{{"packs":[],"shared":[{{"file":"{name}","url":"https://a.example/x",
                    "size":1,"sha256":"{}"}}]}}"#,
                "a".repeat(64)
            );
            assert!(serde_json::from_str::<Manifest>(&list).is_err(), "{name}");
        }
    }
}
