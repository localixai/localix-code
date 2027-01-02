//! The files a text is said with, as any bytes (V5): a net is read, computed over a few numbers, and made small as a download is.
//! They are held to a SHA-256 as they are downloaded, so what is here is the second wall: no step panics, reads past the end or
//! asks for memory the file does not have, whatever it says of itself. The first byte chooses what is done.
//!
//!   cargo +nightly fuzz run speech_files fuzz/corpus/speech_files

#![no_main]

use libfuzzer_sys::fuzz_target;
use localixd_speech::{Bits, Net, Tensor, pack};

/// What the net of every step takes (`crates/speech/tests/fixtures/steps.py`).
fn given() -> [(&'static str, Tensor); 3] {
    let count = |first: f32| {
        let all = (0_u8..48).map(|at| (f32::from(at) - first) / 8.0);
        Tensor::real(vec![2, 4, 6], all.collect())
    };
    [
        ("sound", count(20.0)),
        ("other", count(3.0)),
        ("signs", Tensor::whole(vec![2, 3], (0..6).collect())),
    ]
}

fuzz_target!(|data: &[u8]| {
    let Some((what, bytes)) = data.split_first() else {
        return;
    };
    match what % 3 {
        0 => {
            if let Ok(net) = Net::read(bytes) {
                let _made = net.run(given());
            }
        }
        few => {
            let bits = if few == 1 { Bits::Four } else { Bits::Eight };
            // What was made small is a net still, where it was one.
            if let Ok(small) = pack(bytes, bits) {
                let _net = Net::read(&small[..]);
            }
        }
    }
});
