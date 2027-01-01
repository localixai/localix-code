//! The voice: a sentence in, its sound out. How long it lasts is worked out first, then noise of that length is turned step by
//! step into what the sentence sounds like, and that into sound.
use std::io::BufReader;
use std::path::Path;

use rayon::ThreadPool;
use serde::Deserialize;

use crate::fault::Unspoken;
use crate::net::Net;
use crate::tensor::Tensor;
use crate::text::signs;
use localixd_nets::guard::{guarded, threads};
use localixd_nets::numbers::{count, real, whole};

/// Samples a second.
pub const RATE: u32 = 44_100;
/// So many samples are one place of what the nets work on.
const PLACE: usize = 512 * 6;
/// How much is known of each place.
const DEEP: usize = 24 * 6;
/// More steps are a little cleaner and take longer.
const STEPS: usize = 8;
/// The pace the authors speak their own examples at.
const PACE: f32 = 1.05;

/// The files it needs, by their names in the folder; a voice's own is `<name>.json`.
pub const FILES: [&str; 5] = [
    "duration_predictor.onnx",
    "text_encoder.onnx",
    "vector_estimator.onnx",
    "vocoder.onnx",
    "unicode_indexer.json",
];

/// Who speaks.
#[derive(Debug)]
pub struct Manner {
    pace: Tensor,
    sound: Tensor,
}

#[derive(Deserialize)]
struct Numbers {
    dims: Vec<usize>,
    data: Vec<Vec<Vec<f32>>>,
}

#[derive(Deserialize)]
struct MannerFile {
    style_dp: Numbers,
    style_ttl: Numbers,
}

fn numbers(is: Numbers) -> Result<Tensor, Unspoken> {
    let all: Vec<f32> = is.data.into_iter().flatten().flatten().collect();
    if all.len() == is.dims.iter().product::<usize>() {
        Ok(Tensor::real(is.dims, all))
    } else {
        Err("the voice's file is damaged".into())
    }
}

/// The nets, ready to speak.
#[derive(Debug)]
pub struct Speaker {
    lasts: Net,
    reads: Net,
    forms: Net,
    sounds: Net,
    known: Vec<i64>,
    /// The threads it is computed on.
    threads: ThreadPool,
}

fn file(folder: &Path, name: &str) -> Result<Vec<u8>, Unspoken> {
    std::fs::read(folder.join(name)).map_err(|why| Unspoken::read(format!("{name}: {why}")))
}

impl Speaker {
    /// Reads the nets from that folder.
    ///
    /// # Errors
    /// When a file is missing or damaged.
    pub fn open(folder: &Path) -> Result<Self, Unspoken> {
        let [lasts, reads, forms, sounds, known] = FILES;
        let net = |name: &str| {
            let opened = std::fs::File::open(folder.join(name));
            let from = opened.map_err(|why| Unspoken::read(format!("{name}: {why}")))?;
            Net::read(BufReader::new(from)).map_err(|why| why.of(name))
        };
        let threads =
            threads().map_err(|why| Unspoken::read(format!("no threads to speak on: {why}")))?;
        Ok(Self {
            threads,
            lasts: net(lasts)?,
            reads: net(reads)?,
            forms: net(forms)?,
            sounds: net(sounds)?,
            known: serde_json::from_slice(&file(folder, known)?)
                .map_err(|why| Unspoken::read(format!("{known}: {why}")))?,
        })
    }

    /// Reads who is to speak.
    ///
    /// # Errors
    /// When there is no such voice, or its file is damaged.
    pub fn manner(folder: &Path, name: &str) -> Result<Manner, Unspoken> {
        let name = format!("{name}.json");
        let is: MannerFile = serde_json::from_slice(&file(folder, &name)?)
            .map_err(|why| Unspoken::read(format!("{name}: {why}")))?;
        Ok(Manner {
            pace: numbers(is.style_dp)?,
            sound: numbers(is.style_ttl)?,
        })
    }

    /// The sound of one sentence, from -1 to 1, or none where `on` says it is not wanted any more.
    ///
    /// # Errors
    /// When the nets cannot be computed; a panic is one more reason, told without a word of the sentence (S7).
    pub fn say(
        &self,
        sentence: &str,
        language: &str,
        manner: &Manner,
        on: impl Fn() -> bool + Sync,
    ) -> Result<Option<Vec<f32>>, Unspoken> {
        let made = || self.made(&signs(sentence, language, &self.known), manner, &on);
        // Guarded on the thread it is done on: that is where a panic says its place.
        self.threads
            .install(|| guarded(made))
            .map_err(Unspoken::read)?
    }

    fn made(
        &self,
        signs: &[i64],
        manner: &Manner,
        on: &(impl Fn() -> bool + Sync),
    ) -> Result<Option<Vec<f32>>, Unspoken> {
        let long = signs.len();
        let text = Tensor::whole(vec![1, long], signs.to_vec());
        let there = Tensor::real(vec![1, 1, long], vec![1.0; long]);
        let lasts = self.lasts.run([
            ("text_ids", text.clone()),
            ("style_dp", manner.pace.clone()),
            ("text_mask", there.clone()),
        ])?;
        let seconds = lasts.reals()?.first().copied().unwrap_or(0.0) / PACE;
        let samples = whole(seconds.clamp(0.1, 60.0) * real(RATE.into()));
        let samples = usize::try_from(samples).unwrap_or(0);
        let read = self.reads.run([
            ("text_ids", text),
            ("style_ttl", manner.sound.clone()),
            ("text_mask", there.clone()),
        ])?;
        let places = samples.div_ceil(PLACE);
        let mut now = Tensor::real(vec![1, DEEP, places], noise(DEEP * places));
        let whole = Tensor::real(vec![1, 1, places], vec![1.0; places]);
        for step in 0..STEPS {
            if !on() {
                return Ok(None);
            }
            let one = |is: usize| Tensor::real(vec![1], vec![count(is)]);
            now = self.forms.run([
                ("noisy_latent", now),
                ("text_emb", read.clone()),
                ("style_ttl", manner.sound.clone()),
                ("latent_mask", whole.clone()),
                ("text_mask", there.clone()),
                ("current_step", one(step)),
                ("total_step", one(STEPS)),
            ])?;
        }
        if !on() {
            return Ok(None);
        }
        let sound = self.sounds.run([("latent", now)])?;
        let sound = sound.reals()?;
        Ok(Some(sound[..samples.min(sound.len())].to_vec()))
    }
}

/// Noise as nature has it, the same each time: a sentence said again sounds as it did.
fn noise(many: usize) -> Vec<f32> {
    let mut seed = 1_u64;
    let mut next = || -> f32 {
        seed = seed.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mixed = (seed ^ (seed >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        let mixed = (mixed ^ (mixed >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        let part = count(usize::try_from((mixed ^ (mixed >> 31)) >> 40).unwrap_or(0));
        (part + 0.5) / 16_777_216.0
    };
    (0..many)
        .map(|_| (-2.0 * next().ln()).sqrt() * (std::f32::consts::TAU * next()).cos())
        .collect()
}
