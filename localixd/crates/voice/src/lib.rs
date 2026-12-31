//! A voice heard on this machine (`docs/protocol.md`, "`_ai.localix/voice/*`"): the port
//! [`Hearing`](localixd_contracts::hearing::Hearing) carried out by [`Voices`], over the models in
//! the daemon's folder `voice/`. The nets that hear are computed here (`net`), what was most likely said is
//! looked for in what they give (`search`), and it is written as its language is (`spelling`); what tells speech from
//! noise (`pauses`) and one language from another (`language`) are nets as well, small ones. On a Mac it knows the
//! microphone too (`cpal`, in `os`).
//!
//! Hearing a sentence takes hundredths of a second at a time, so each voice is heard on a thread of its
//! own, never on the shell's nor a worker of the runtime's (`voices.rs`). A voice's start is held
//! until its language is known (`hearing.rs`); a model is read by the first voice that needs it and
//! shared by the others until they are let go (`models.rs`). A panic ends its voice alone, and what
//! it would have printed is never written, for it may hold the person's words (`fault.rs`, S7).

mod fault;
mod hearing;
mod language;
mod models;
mod net;
mod os;
mod pauses;
mod search;
mod short;
mod speech;
mod spelling;
mod start;
mod talk;
mod voices;

pub use voices::Voices;

/// The readers of the files that are downloaded, each over the bytes of one: what the fuzzer gives anything to
/// (`fuzz/fuzz_targets/voice_files.rs`, V5). A voice reads them through its own folder.
pub mod files {
    use localixd_nets::packed::Held;

    /// Reads a pack of languages, and its net and search in the language `code`, and hears a fifth of a second of nothing with it:
    /// tables that do not go together may show only then.
    ///
    /// # Errors
    /// Why it is none.
    pub fn pack(bytes: &[u8], code: &str) -> Result<(), String> {
        let held = Held::read(bytes, bytes.len()).map_err(|error| error.to_string())?;
        let whole = || {
            let file = crate::net::File::read(held)?;
            let net = crate::net::Reader::read(&file)?;
            let language = crate::spelling::Language::read(&file, code)?;
            let search =
                crate::search::Search::read(&file, net.wide(), language.place, language.pieces)?;
            let picture = crate::net::Spectrum::default().of(&[0.0; 3_200]);
            let rows = net.of(&picture, language.place);
            search.text(&rows, None, &mut crate::search::Remembered::default());
            Ok(())
        };
        whole().map_err(|error: crate::net::Damaged| error.to_string())
    }

    /// Reads what tells one language from another, and asks it of a fifth of a second of nothing.
    ///
    /// # Errors
    /// Why it is not that.
    pub fn languages(bytes: &[u8]) -> Result<(), String> {
        let held = Held::read(bytes, bytes.len()).map_err(|error| error.to_string())?;
        let read = crate::language::Languages::read(&held);
        let read = read.map_err(|error| error.to_string())?;
        read.likeliest(&[0.0; 3_200], &["en"]);
        Ok(())
    }

    /// Reads what tells speech from silence.
    ///
    /// # Errors
    /// Why it is not that.
    pub fn pauses(bytes: &[u8]) -> Result<(), String> {
        crate::pauses::Pauses::read(bytes)
            .map(drop)
            .map_err(|error| error.to_string())
    }
}

/// Whether this machine can record a voice itself: a Mac with a microphone. Asking opens nothing.
#[must_use]
pub fn records() -> bool {
    <os::Native as os::Microphone>::present()
}
