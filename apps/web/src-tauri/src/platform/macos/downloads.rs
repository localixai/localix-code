//! Streaming file downloads into `~/Downloads` on macOS: chunks write to a hidden `.part` file
//! first, then atomically rename to a deduplicated destination name on finish so no partial file
//! ever appears in Downloads and no existing file is overwritten. Each carries the system's mark of
//! a downloaded file (`quarantine.rs`) before it takes its name. Opening delegates to
//! [`super::open::open_safe_path`] so executables and installers reveal in Finder instead.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde::Serialize;
use tauri::{AppHandle, Manager as _, State, WebviewWindow};
use tauri_plugin_opener::OpenerExt as _;

use super::keeper::held;

/// At most this many active downloads stay open at once; starting another aborts the oldest.
pub(crate) const MAX_ACTIVE: usize = 16;

/// The most characters of a downloaded name that are kept.
const MAX_NAME: usize = 180;

/// The longest ending that is read as a name's extension, its dot included.
const MAX_EXT: usize = 20;

/// What macOS answers once a download is atomically placed in `~/Downloads`.
#[derive(Debug, Clone, Serialize)]
pub(crate) struct SavedDownload {
    /// Final unique filename in `~/Downloads`.
    pub(crate) name: String,
    /// Absolute path on disk for Open / Reveal.
    pub(crate) uri: String,
    /// Friendly destination label shown in the UI.
    pub(crate) place: String,
}

struct Active {
    seq: u64,
    owner: String,
    name: String,
    part: PathBuf,
    dir: PathBuf,
    file: File,
}

impl Active {
    fn cleanup(self) {
        drop(self.file);
        let _ = fs::remove_file(&self.part);
    }
}

/// Active streaming downloads owned by the macOS shell.
#[derive(Default)]
pub(crate) struct MacDownloads {
    inner: Mutex<HashMap<String, Active>>,
    next: AtomicU64,
}

impl MacDownloads {
    pub(crate) fn begin_in(&self, dir: PathBuf, owner: &str, name: &str) -> Result<String, String> {
        let clean = sanitize_name(name);
        let seq = self.next.fetch_add(1, Ordering::Relaxed) + 1;
        let id = format!("dl-{seq}");
        let part = dir.join(format!(".{clean}.{id}.part"));
        let file = File::create(&part).map_err(|why| why.to_string())?;
        let mut evicted = Vec::new();
        {
            let mut map = held(&self.inner);
            while map.len() >= MAX_ACTIVE {
                let Some(oldest) = map
                    .iter()
                    .min_by_key(|(_, entry)| entry.seq)
                    .map(|(key, _)| key.clone())
                else {
                    break;
                };
                if let Some(entry) = map.remove(&oldest) {
                    evicted.push(entry);
                }
            }
            map.insert(
                id.clone(),
                Active {
                    seq,
                    owner: owner.to_owned(),
                    name: clean,
                    part,
                    dir,
                    file,
                },
            );
        }
        evicted.into_iter().for_each(Active::cleanup);
        Ok(id)
    }

    pub(crate) fn write(&self, id: &str, bytes: &[u8]) -> Result<(), String> {
        let mut map = held(&self.inner);
        let active = map
            .get_mut(id)
            .ok_or_else(|| "Download session not found".to_owned())?;
        active.file.write_all(bytes).map_err(|why| why.to_string())
    }

    pub(crate) fn finish(&self, id: &str) -> Result<SavedDownload, String> {
        let mut active = held(&self.inner)
            .remove(id)
            .ok_or_else(|| "Download session not found".to_owned())?;
        let written = active.file.flush();
        if let Err(why) = written.and_then(|()| super::quarantine::mark(&active.file)) {
            active.cleanup();
            return Err(why.to_string());
        }
        drop(active.file);
        let (final_name, dest) = unique_path(&active.dir, &active.name);
        if let Err(why) = fs::rename(&active.part, &dest) {
            let _ = fs::remove_file(&active.part);
            return Err(why.to_string());
        }
        Ok(SavedDownload {
            name: final_name,
            uri: dest.to_string_lossy().into_owned(),
            place: "Downloads".to_owned(),
        })
    }

    pub(crate) fn abort(&self, id: &str) {
        let active = held(&self.inner).remove(id);
        if let Some(active) = active {
            active.cleanup();
        }
    }

    pub(crate) fn forget_owner(&self, label: &str) {
        let gone: Vec<Active> = held(&self.inner)
            .extract_if(|_, entry| entry.owner == label)
            .map(|(_, entry)| entry)
            .collect();
        gone.into_iter().for_each(Active::cleanup);
    }

    pub(crate) fn forget_all(&self) {
        let gone: Vec<Active> = held(&self.inner).drain().map(|(_, entry)| entry).collect();
        gone.into_iter().for_each(Active::cleanup);
    }
}

/// Strips directory parts, control characters, and leading dots so downloaded names stay inside
/// `~/Downloads` cleanly.
pub(crate) fn sanitize_name(raw: &str) -> String {
    let base = raw
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .chars()
        .map(|ch| {
            if ch.is_control() || matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
            {
                '_'
            } else {
                ch
            }
        })
        .collect::<String>();
    let trimmed = base.trim().trim_start_matches('.');
    if trimmed.is_empty() {
        "download".to_owned()
    } else {
        shorten(trimmed)
    }
}

/// A name of at most [`MAX_NAME`] characters, cut before its extension, which opens the file.
fn shorten(name: &str) -> String {
    let (stem, ext) = split_name(name);
    let ending = ext.chars().count();
    // What follows a dot far from the end is the name's own words.
    if name.chars().count() <= MAX_NAME || ending > MAX_EXT {
        return name.chars().take(MAX_NAME).collect();
    }
    stem.chars()
        .take(MAX_NAME - ending)
        .chain(ext.chars())
        .collect()
}

fn split_name(name: &str) -> (&str, &str) {
    match name.rfind('.') {
        Some(dot) if dot > 0 => (&name[..dot], &name[dot..]),
        _ => (name, ""),
    }
}

/// Picks `dir/name` when unused, else `dir/stem (1).ext`, `dir/stem (2).ext`, and so on.
pub(crate) fn unique_path(dir: &Path, name: &str) -> (String, PathBuf) {
    let first = dir.join(name);
    if !first.exists() {
        return (name.to_owned(), first);
    }
    let (stem, ext) = split_name(name);
    for index in 1..1000 {
        let candidate = format!("{stem} ({index}){ext}");
        let path = dir.join(&candidate);
        if !path.exists() {
            return (candidate, path);
        }
    }
    let fallback = format!("{stem}-{}{ext}", std::process::id());
    (fallback.clone(), dir.join(fallback))
}

fn downloads_dir() -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME").ok_or_else(|| "HOME is not set".to_owned())?;
    let dir = PathBuf::from(home).join("Downloads");
    fs::create_dir_all(&dir).map_err(|why| why.to_string())?;
    Ok(dir)
}

/// Window `label` closed: closes its open downloads and removes their partial files.
pub(crate) fn forget(app: &AppHandle, label: &str) {
    if let Some(state) = app.try_state::<MacDownloads>() {
        state.forget_owner(label);
    }
}

/// The app is exiting: closes every open download and removes every partial file.
pub(crate) fn forget_all(app: &AppHandle) {
    if let Some(state) = app.try_state::<MacDownloads>() {
        state.forget_all();
    }
}

#[tauri::command]
pub(crate) async fn download_begin(
    window: WebviewWindow,
    state: State<'_, MacDownloads>,
    name: String,
) -> Result<String, String> {
    let dir = downloads_dir()?;
    state.begin_in(dir, window.label(), &name)
}

#[tauri::command]
pub(crate) async fn download_write(
    state: State<'_, MacDownloads>,
    id: String,
    data: String,
) -> Result<(), String> {
    let bytes = STANDARD.decode(data).map_err(|why| why.to_string())?;
    state.write(&id, &bytes)
}

#[tauri::command]
pub(crate) async fn download_finish(
    state: State<'_, MacDownloads>,
    id: String,
) -> Result<SavedDownload, String> {
    state.finish(&id)
}

#[tauri::command]
pub(crate) async fn download_abort(
    state: State<'_, MacDownloads>,
    id: String,
) -> Result<(), String> {
    state.abort(&id);
    Ok(())
}

#[tauri::command]
pub(crate) fn download_open(app: AppHandle, uri: String) -> Result<(), String> {
    super::open::open_safe_path(app, uri)
}

#[tauri::command]
pub(crate) fn download_reveal(app: AppHandle, uri: String) -> Result<(), String> {
    app.opener()
        .reveal_item_in_dir(Path::new(&uri))
        .map_err(|why| why.to_string())
}

#[cfg(test)]
#[path = "downloads_tests.rs"]
mod tests;
