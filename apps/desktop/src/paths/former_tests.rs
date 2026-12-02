//! Tests of `former`: what this app kept under its names before (LLX Desk 0.1.6's, Localix
//! Terminal's) carried to this app's: folders, database and program, in a scratch directory,
//! never the person's home.

use std::os::unix::io::AsRawFd as _;
use std::path::{Path, PathBuf};

use super::{Places, carry, database, folder, held_by, program};
use crate::testing::Scratch;

fn text(path: &Path) -> String {
    std::fs::read_to_string(path).unwrap()
}

/// A run under `home` with nothing named: the default folders, `exe` the program that runs.
fn places<'a>(
    home: &'a Path,
    data: &'a Path,
    config: &'a Path,
    exe: &'a dyn Fn() -> Option<PathBuf>,
) -> Places<'a> {
    Places {
        home: Some(home),
        share: None,
        data,
        named: false,
        config: Some(config),
        exe,
    }
}

#[test]
fn a_person_of_localix_terminal_finds_their_data_and_settings_under_the_new_names() {
    let scratch = Scratch::new();
    let home = scratch.path();
    scratch.file(".local/share/llxterm/llxterm.sqlite", "db");
    scratch.file(".local/share/llxterm/llxterm.sqlite-wal", "wal");
    scratch.file(".local/share/llxterm/llxterm.sqlite-shm", "shm");
    scratch.file(".local/share/llxterm/shell/zsh/.zshrc", "rc");
    scratch.file(".local/share/llxterm/window.json", "window");
    scratch.file(".config/llxterm/settings.json", "{}");
    scratch.file(".config/llxterm/secrets/token", "secret");
    // Linux: the program Localix Terminal's updater left, which is the one that runs.
    let program = scratch.file(".local/share/llxterm/llxterm", "this program");
    let exe = home.join("running");
    std::fs::hard_link(&program, &exe).unwrap();
    let (data, config) = (
        home.join(".local/share/llxcode"),
        home.join(".config/llxcode"),
    );
    let said = carry(&places(home, &data, &config, &|| Some(exe.clone())));
    assert!(said.len() >= 3, "{said:?}");
    assert!(!home.join(".local/share/llxterm").exists());
    assert!(!home.join(".config/llxterm").exists());
    assert_eq!(text(&data.join("llxcode.sqlite")), "db");
    assert_eq!(text(&data.join("llxcode.sqlite-wal")), "wal");
    assert_eq!(text(&data.join("llxcode.sqlite-shm")), "shm");
    assert_eq!(text(&data.join("shell/zsh/.zshrc")), "rc");
    assert_eq!(text(&data.join("window.json")), "window");
    assert_eq!(text(&config.join("settings.json")), "{}");
    assert_eq!(text(&config.join("secrets/token")), "secret");
    // The program that runs takes the place install.sh gives this app's.
    assert_eq!(text(&data.join("llxcode")), "this program");
    assert!(!data.join("llxterm").exists());
    // Done once: the second start finds nothing to carry.
    assert!(carry(&places(home, &data, &config, &|| Some(exe.clone()))).is_empty());
}

#[test]
fn a_person_of_llx_desk_0_1_6_comes_straight_to_the_new_names() {
    let scratch = Scratch::new();
    let home = scratch.path();
    scratch.file(".local/share/llx-desk/llx-desk.sqlite", "db");
    scratch.file(".local/share/llx-desk/catalog/index", "index");
    scratch.file(".config/llx-desk/settings.json", "{}");
    let exe = scratch.file(".local/share/llx-desk/llx-desk", "this program");
    let (data, config) = (
        home.join(".local/share/llxcode"),
        home.join(".config/llxcode"),
    );
    // The folder moves under the running program: it is found again at its new place.
    let there = data.join("llx-desk");
    let said = carry(&places(home, &data, &config, &|| Some(there.clone())));
    assert!(!said.is_empty());
    assert!(!exe.exists() && !home.join(".local/share/llx-desk").exists());
    assert_eq!(text(&data.join("llxcode.sqlite")), "db");
    assert_eq!(text(&data.join("catalog/index")), "index");
    assert_eq!(text(&config.join("settings.json")), "{}");
    assert_eq!(text(&data.join("llxcode")), "this program");
}

#[test]
fn a_person_who_used_the_new_app_already_keeps_what_it_made() {
    let scratch = Scratch::new();
    let home = scratch.path();
    scratch.file(".local/share/llxterm/llxterm.sqlite", "old");
    scratch.file(".local/share/llxcode/llxcode.sqlite", "new");
    scratch.file(".config/llxterm/settings.json", "{\"old\":1}");
    scratch.file(".config/llxcode/settings.json", "{\"new\":1}");
    let exe = home.join("elsewhere");
    let (data, config) = (
        home.join(".local/share/llxcode"),
        home.join(".config/llxcode"),
    );
    let said = carry(&places(home, &data, &config, &|| Some(exe.clone())));
    assert!(said[0].contains("has a database of its own"), "{said:?}");
    assert_eq!(text(&data.join("llxcode.sqlite")), "new");
    assert_eq!(
        text(&home.join(".local/share/llxterm/llxterm.sqlite")),
        "old"
    );
    assert_eq!(text(&config.join("settings.json")), "{\"new\":1}");
}

#[test]
fn the_data_folder_is_renamed_whole_with_its_database_and_its_journal() {
    let scratch = Scratch::new();
    let share = scratch.path().join(".local/share");
    scratch.file(".local/share/llx-desk/llx-desk.sqlite", "db");
    scratch.file(".local/share/llx-desk/llx-desk.sqlite-wal", "wal");
    scratch.file(".local/share/llx-desk/llx-desk.sqlite-shm", "shm");
    scratch.file(".local/share/llx-desk/shell/zsh/.zshrc", "rc");
    let (old, new) = (share.join("llx-desk"), share.join("llxcode"));
    let said = folder("llx-desk", &old, &new, true);
    assert_eq!(said.len(), 1, "{said:?}");
    assert!(
        said[0].ends_with(&format!("is now {}", new.display())),
        "{said:?}"
    );
    assert!(!old.exists());
    assert_eq!(text(&new.join("llxcode.sqlite")), "db");
    assert_eq!(text(&new.join("llxcode.sqlite-wal")), "wal");
    assert_eq!(text(&new.join("llxcode.sqlite-shm")), "shm");
    assert_eq!(text(&new.join("shell/zsh/.zshrc")), "rc");
    // Done once: there is nothing left to carry the second time.
    assert!(folder("llx-desk", &old, &new, true).is_empty());
}

#[test]
fn a_database_that_cannot_move_whole_leaves_the_folder_as_it_was() {
    let scratch = Scratch::new();
    let old = scratch.path().join("llxterm");
    let new = scratch.path().join("llxcode");
    scratch.file("llxterm/llxterm.sqlite", "db");
    scratch.file("llxterm/llxterm.sqlite-wal", "wal");
    // A journal under the new name already, with no database: the two would not belong together.
    scratch.file("llxterm/llxcode.sqlite-wal", "stray");
    let said = folder("llxterm", &old, &new, true);
    assert!(said[0].contains("stays"), "{said:?}");
    assert!(!new.exists());
    assert_eq!(text(&old.join("llxterm.sqlite")), "db");
    assert_eq!(text(&old.join("llxterm.sqlite-wal")), "wal");
}

#[test]
fn a_folder_this_app_made_without_a_database_is_given_what_it_lacks() {
    let scratch = Scratch::new();
    let old = scratch.path().join("llxterm");
    let new = scratch.path().join("llxcode");
    scratch.file("llxterm/llxterm.sqlite", "db");
    scratch.file("llxterm/window.json", "old window");
    scratch.file("llxterm/catalog/index", "index");
    // install.sh's program, as the former app put it on Linux: no data.
    scratch.file("llxterm/llxterm", "old program");
    scratch.file("llxcode/llxcode", "new program");
    scratch.file("llxcode/window.json", "new window");
    let said = folder("llxterm", &old, &new, true);
    assert_eq!(text(&new.join("llxcode.sqlite")), "db");
    assert_eq!(text(&new.join("catalog/index")), "index");
    // What the new folder has is its own; the old program stays with what stayed.
    assert_eq!(text(&new.join("window.json")), "new window");
    assert_eq!(text(&old.join("window.json")), "old window");
    assert_eq!(text(&old.join("llxterm")), "old program");
    assert!(!new.join("llxterm").exists());
    assert!(
        said.iter().any(|line| line.contains("window.json stays")),
        "{said:?}"
    );
}

#[test]
fn a_folder_this_app_has_used_already_is_not_mixed_with_the_old() {
    let scratch = Scratch::new();
    let old = scratch.path().join("llxterm");
    let new = scratch.path().join("llxcode");
    scratch.file("llxterm/llxterm.sqlite", "old");
    scratch.file("llxterm/catalog/index", "index");
    scratch.file("llxcode/llxcode.sqlite", "new");
    let said = folder("llxterm", &old, &new, true);
    assert!(said[0].contains("has a database of its own"), "{said:?}");
    assert_eq!(text(&old.join("llxterm.sqlite")), "old");
    assert!(old.join("catalog/index").exists() && !new.join("catalog").exists());
    // Settings have no database: the new folder is given what it lacks.
    scratch.file("config/llxterm/secrets/token", "secret");
    scratch.file("config/llxcode/settings.json", "{}");
    let config = scratch.path().join("config");
    folder(
        "llxterm",
        &config.join("llxterm"),
        &config.join("llxcode"),
        false,
    );
    assert_eq!(text(&config.join("llxcode/secrets/token")), "secret");
    assert!(
        !config.join("llxterm").exists(),
        "an emptied folder is removed"
    );
}

#[test]
fn a_folder_the_person_named_keeps_its_place_and_its_database_takes_the_new_name() {
    let scratch = Scratch::new();
    let dir = scratch.path();
    scratch.file("llxterm.sqlite", "db");
    scratch.file("llxterm.sqlite-wal", "wal");
    assert_eq!(database("llxterm", dir).len(), 1);
    assert_eq!(text(&dir.join("llxcode.sqlite")), "db");
    assert_eq!(text(&dir.join("llxcode.sqlite-wal")), "wal");
    assert!(!dir.join("llxterm.sqlite").exists());
    // Once this app has its own, an old one found beside it is left alone, and nothing is said.
    scratch.file("llxterm.sqlite", "older");
    assert!(database("llxterm", dir).is_empty());
    assert_eq!(text(&dir.join("llxcode.sqlite")), "db");
    assert_eq!(text(&dir.join("llxterm.sqlite")), "older");
    // No folder of the former app's: nothing to do.
    assert!(folder("llxterm", &dir.join("absent"), &dir.join("llxcode"), true).is_empty());
}

#[test]
fn only_the_program_that_runs_takes_the_place_install_sh_gives_this_app() {
    let scratch = Scratch::new();
    let share = scratch.path();
    // The former app's updater put this app at its own program's place; the data folder came
    // along.
    let exe = scratch.file("llxcode/llxterm", "this program");
    let other = scratch.file("elsewhere/llxcode", "another program");
    assert!(program(share, &other).is_empty());
    assert!(exe.exists());
    let said = program(share, &exe);
    assert_eq!(said.len(), 1, "{said:?}");
    assert_eq!(text(&share.join("llxcode/llxcode")), "this program");
    assert!(!exe.exists());
    // Where the program kept a folder of its own (XDG_DATA_HOME apart from the data).
    let scratch = Scratch::new();
    let share = scratch.path();
    let exe = scratch.file("llxterm/llxterm", "this program");
    program(share, &exe);
    assert_eq!(text(&share.join("llxcode/llxcode")), "this program");
    assert!(!share.join("llxterm").exists());
    // A program there already is never replaced.
    let exe = scratch.file("llx-desk/llx-desk", "again");
    assert!(program(share, &exe).is_empty());
    assert_eq!(text(&share.join("llxcode/llxcode")), "this program");
}

#[test]
fn a_former_app_is_known_to_run_while_it_holds_its_lock() {
    let scratch = Scratch::new();
    let lock = scratch.file("llxterm-501/desk.lock", "4242");
    assert_eq!(held_by(&lock), None);
    let holder = std::fs::File::open(&lock).unwrap();
    // SAFETY: flock on a descriptor this test owns.
    let taken = unsafe { libc::flock(holder.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) };
    assert_eq!(taken, 0);
    assert_eq!(held_by(&lock), Some(4242));
    drop(holder);
    assert_eq!(held_by(&lock), None);
    assert_eq!(held_by(&scratch.path().join("absent")), None);
}
