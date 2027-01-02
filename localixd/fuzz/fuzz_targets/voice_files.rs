//! The files a voice is heard with, as any bytes (V5): a pack of languages, what tells pauses and what tells languages. They
//! are held to a SHA-256 as they are downloaded, so what is here is the second wall: none of the readers panics, reads past
//! the end or asks for memory the file does not have, whatever it says of itself. The first byte chooses the reader.
//!
//!   cargo +nightly fuzz run voice_files fuzz/corpus/voice_files

#![no_main]

use libfuzzer_sys::fuzz_target;
use localixd_voice::files;

fuzz_target!(|data: &[u8]| {
    let Some((reader, bytes)) = data.split_first() else {
        return;
    };
    let read = match reader % 3 {
        0 => files::pack(bytes, "en"),
        1 => files::pauses(bytes),
        _ => files::languages(bytes),
    };
    if let Err(why) = read {
        assert!(!why.is_empty());
    }
});
