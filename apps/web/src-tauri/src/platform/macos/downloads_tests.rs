//! Unit tests for macOS download filename sanitization, deduplication, owner cleanup, and caps.

#![allow(clippy::unwrap_used)]

use std::fs;
use std::path::PathBuf;

use super::{MAX_ACTIVE, MacDownloads, sanitize_name, unique_path};

fn scratch_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("localix-dl-test-{tag}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn sanitizes_traversal_hidden_and_control_names() {
    assert_eq!(sanitize_name("../../evil.apk"), "evil.apk");
    assert_eq!(sanitize_name("...hidden"), "hidden");
    assert_eq!(sanitize_name("bad:name?.txt"), "bad_name_.txt");
    assert_eq!(sanitize_name("///"), "download");
    assert_eq!(sanitize_name("a\0b.bin"), "a_b.bin");
}

/// A person's file opens by its extension, however long its name is.
#[test]
fn a_name_that_is_cut_keeps_its_extension() {
    let long = "x".repeat(190);
    let cut = sanitize_name(&format!("{long}.pdf"));
    assert_eq!(cut, format!("{}.pdf", "x".repeat(176)));
    assert_eq!(sanitize_name(&long), "x".repeat(180), "no extension");
    // What follows a dot far from the end is the name's own words.
    let words = format!("Notes. {long}");
    assert_eq!(sanitize_name(&words), words[..180]);
}

#[test]
fn deduplicates_existing_download_names_preserving_extension() {
    let dir = std::env::temp_dir().join(format!("localix-dl-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();

    let (first_name, first_path) = unique_path(&dir, "app.apk");
    assert_eq!(first_name, "app.apk");
    fs::write(&first_path, b"1").unwrap();

    let (second_name, second_path) = unique_path(&dir, "app.apk");
    assert_eq!(second_name, "app (1).apk");
    fs::write(&second_path, b"2").unwrap();

    let (third_name, _) = unique_path(&dir, "app.apk");
    assert_eq!(third_name, "app (2).apk");

    fs::write(dir.join("README"), b"x").unwrap();
    let (readme_name, _) = unique_path(&dir, "README");
    assert_eq!(readme_name, "README (1)");

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn forget_owner_removes_only_that_windows_partial_files() {
    let dir = scratch_dir("forget-owner");
    let downloads = MacDownloads::default();
    let main_id = downloads.begin_in(dir.clone(), "main", "a.bin").unwrap();
    let other_id = downloads.begin_in(dir.clone(), "win-2", "b.bin").unwrap();
    downloads.write(&main_id, b"hello").unwrap();
    downloads.write(&other_id, b"world").unwrap();

    let main_part = dir.join(format!(".a.bin.{main_id}.part"));
    let other_part = dir.join(format!(".b.bin.{other_id}.part"));
    assert!(main_part.exists());
    assert!(other_part.exists());

    downloads.forget_owner("main");
    assert!(!main_part.exists());
    assert!(downloads.write(&main_id, b"!").is_err());
    assert!(other_part.exists());

    let saved = downloads.finish(&other_id).unwrap();
    assert_eq!(saved.name, "b.bin");
    assert_eq!(fs::read(dir.join("b.bin")).unwrap(), b"world");

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn forget_all_clears_every_open_download_and_partial_file() {
    let dir = scratch_dir("forget-all");
    let downloads = MacDownloads::default();
    let first = downloads.begin_in(dir.clone(), "main", "one.txt").unwrap();
    let second = downloads.begin_in(dir.clone(), "win-2", "two.txt").unwrap();

    downloads.forget_all();
    assert!(!dir.join(format!(".one.txt.{first}.part")).exists());
    assert!(!dir.join(format!(".two.txt.{second}.part")).exists());
    assert!(downloads.finish(&first).is_err());
    assert!(downloads.finish(&second).is_err());

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn cap_evicts_oldest_active_download_and_deletes_its_part_file() {
    let dir = scratch_dir("cap");
    let downloads = MacDownloads::default();
    let mut ids = Vec::new();
    for i in 0..MAX_ACTIVE {
        let id = downloads
            .begin_in(dir.clone(), "main", &format!("f{i}.bin"))
            .unwrap();
        ids.push(id);
    }
    let oldest = ids[0].clone();
    let oldest_part = dir.join(format!(".f0.bin.{oldest}.part"));
    assert!(oldest_part.exists());

    let extra = downloads
        .begin_in(dir.clone(), "main", "extra.bin")
        .unwrap();
    assert!(!oldest_part.exists());
    assert!(downloads.write(&oldest, b"x").is_err());
    assert!(downloads.write(&extra, b"ok").is_ok());

    downloads.forget_all();
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn a_finished_download_carries_the_systems_mark_of_a_downloaded_file() {
    let dir = scratch_dir("mark");
    let downloads = MacDownloads::default();
    let id = downloads.begin_in(dir.clone(), "main", "tool.pkg").unwrap();
    downloads.write(&id, b"bytes").unwrap();
    let saved = downloads.finish(&id).unwrap();

    let read = std::process::Command::new("/usr/bin/xattr")
        .args(["-p", "com.apple.quarantine", &saved.uri])
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&read.stderr);
    assert!(read.status.success(), "no mark: {said}");
    let mark = String::from_utf8(read.stdout).unwrap();
    let parts: Vec<&str> = mark.trim_end().split(';').collect();
    assert_eq!(parts.len(), 4, "{mark}");
    assert_eq!((parts[0], parts[2]), ("0081", "Localix Code"));
    assert!(u64::from_str_radix(parts[1], 16).unwrap() > 0);
    assert_eq!(fs::read(&saved.uri).unwrap(), b"bytes");

    let _ = fs::remove_dir_all(&dir);
}
