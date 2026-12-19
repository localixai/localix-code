//! Streaming file downloads into `~/Downloads` on macOS: chunks write to a hidden `.part` file
//! first, then atomically rename to a deduplicated destination name on finish so no partial file
//! ever appears in Downloads and no existing file is overwritten. Opening delegates to
//! [`super::open::open_safe_path`] so executables and installers reveal in Finder instead.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde::Serialize;
use tauri::{AppHandle, Manager as _, State, WebviewWindow};
use tauri_plugin_opener::OpenerExt as _;

/// At most this many active downloads stay open at once; starting another aborts the oldest.
pub(crate) const MAX_ACTIVE: usize = 16;

/// What macOS answers once a download is atomically placed in `~/Downloads`.
#[derive(Debug, Clone, Serialize)]
pub(crate) struct SavedDownload {
    /// Final unique filename in `~/Downloads`.
    pub(crate) name: String,
    /// Absolute path on disk for Open / Reveal.
    pub(crate) uri: String,
    /// MIME type passed when starting the transfer.
    pub(crate) mime: String,
    /// Friendly destination label shown in the UI.
    pub(crate) place: String,
}

struct Active {
    seq: u64,
    owner: String,
    name: String,
    mime: String,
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
    fn lock(&self) -> MutexGuard<'_, HashMap<String, Active>> {
        self.inner
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    pub(crate) fn begin_in(
        &self,
        dir: PathBuf,
        owner: &str,
        name: &str,
        mime: &str,
    ) -> Result<String, String> {
        let clean = sanitize_name(name);
        let seq = self.next.fetch_add(1, Ordering::Relaxed) + 1;
        let id = format!("dl-{seq}");
        let part = dir.join(format!(".{clean}.{id}.part"));
        let file = File::create(&part).map_err(|why| why.to_string())?;
        let mut evicted = Vec::new();
        {
            let mut map = self.lock();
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
                    mime: if mime.is_empty() {
                        "application/octet-stream".to_owned()
                    } else {
                        mime.to_owned()
                    },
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
        let mut map = self.lock();
        let active = map
            .get_mut(id)
            .ok_or_else(|| "Download session not found".to_owned())?;
        active.file.write_all(bytes).map_err(|why| why.to_string())
    }

    pub(crate) fn finish(&self, id: &str) -> Result<SavedDownload, String> {
        let mut active = self
            .lock()
            .remove(id)
            .ok_or_else(|| "Download session not found".to_owned())?;
        if let Err(why) = active.file.flush() {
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
            mime: active.mime,
            place: "Downloads".to_owned(),
        })
    }

    pub(crate) fn abort(&self, id: &str) {
        let active = self.lock().remove(id);
        if let Some(active) = active {
            active.cleanup();
        }
    }

    pub(crate) fn forget_owner(&self, label: &str) {
        let gone: Vec<Active> = {
            let mut map = self.lock();
            let ids: Vec<String> = map
                .iter()
                .filter(|(_, entry)| entry.owner == label)
                .map(|(id, _)| id.clone())
                .collect();
            ids.into_iter().filter_map(|id| map.remove(&id)).collect()
        };
        gone.into_iter().for_each(Active::cleanup);
    }

    pub(crate) fn forget_all(&self) {
        let gone: Vec<Active> = self.lock().drain().map(|(_, entry)| entry).collect();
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
        trimmed.chars().take(180).collect()
    }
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
    mime: String,
) -> Result<String, String> {
    let dir = downloads_dir()?;
    state.begin_in(dir, window.label(), &name, &mime)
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
pub(crate) fn download_open(app: AppHandle, uri: String, mime: String) -> Result<(), String> {
    let _ = mime;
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
