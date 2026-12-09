//! Tests of the daemon's keeper, against a home and a release folder of the test's own (never the
//! person's `~/.localixd`): installed when missing, one install shared, a copy of the person's
//! used as it is, and only the copy in localixd's home brought up to date.

use std::sync::Arc;

use super::fetched::tests::{SYSTEM, key, published};
use super::*;
use crate::fetch::tests::folder;

/// The oldest localixd these tests' chats speak to.
const NEEDS: Version = Version(0, 1, 0);

/// A keeper of `home`, reading the releases at `releases` signed with `key`, whose chats need
/// [`NEEDS`].
fn keeper(home: &Path, releases: &str, key: &str) -> Daemon {
    needing(home, releases, key, NEEDS)
}

/// A keeper whose chats need localixd `needs` or newer.
pub(super) fn needing(home: &Path, releases: &str, key: &str, needs: Version) -> Daemon {
    Daemon::new(Given {
        home: Some(home.to_path_buf()),
        releases: releases.to_string(),
        key: key.to_string(),
        system: Some(SYSTEM),
        named: None,
        needs,
    })
}

/// A program at `path` that says `version`.
pub(super) fn program(path: &Path, version: &str) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, format!("#!/bin/sh\necho {version}\n")).unwrap();
    let mut mode = std::fs::metadata(path).unwrap().permissions();
    std::os::unix::fs::PermissionsExt::set_mode(&mut mode, 0o755);
    std::fs::set_permissions(path, mode).unwrap();
}

#[test]
fn a_chat_with_no_localixd_installs_the_latest_and_the_next_finds_it() {
    let dir = folder("daemon-missing");
    let (private, public) = key(&dir);
    let releases = published(&dir, "0.1.0", "0.1.0", &private);
    let home = dir.join("home");
    let daemon = keeper(&home, &releases, &public);
    let told = Mutex::new(vec![]);
    let installing = |version: Option<Version>| told.lock().unwrap().push(version);
    let found = daemon.ready(None, &installing).unwrap();
    // Started through the app's link to the copy, which a shared daemon follows to the next one.
    assert_eq!(found.program, home.join(".localixd/bin/localixd"));
    let link = std::fs::read_link(&found.program).unwrap();
    assert_eq!(link, Path::new("localixd-0.1.0"));
    assert_eq!((found.version, found.from), (Some(NEEDS), Origin::Kept));
    assert_eq!(*told.lock().unwrap(), vec![Some(NEEDS)]);
    assert_eq!(daemon.told().used, Some(found.clone()));
    // Its home is the person's alone, and nothing is written into ~/.local/bin.
    let mode = std::fs::metadata(home.join(".localixd"))
        .unwrap()
        .permissions();
    assert_eq!(
        std::os::unix::fs::PermissionsExt::mode(&mode) & 0o777,
        0o700
    );
    assert!(!home.join(".local").exists());
    // The next chat finds it, and installs nothing.
    assert_eq!(daemon.ready(None, &installing).unwrap(), found);
    assert_eq!(told.lock().unwrap().len(), 1);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn two_chats_opening_at_once_share_one_install() {
    let dir = folder("daemon-shared");
    let (private, public) = key(&dir);
    let releases = published(&dir, "0.1.0", "0.1.0", &private);
    let home = dir.join("home");
    let daemon = Arc::new(keeper(&home, &releases, &public));
    let chat = |name: &str| {
        let daemon = Arc::clone(&daemon);
        std::thread::Builder::new()
            .name(name.into())
            .spawn(move || daemon.ready(None, &|_| {}).unwrap())
            .unwrap()
    };
    let (first, second) = (chat("first-chat"), chat("second-chat"));
    let found = [first.join().unwrap(), second.join().unwrap()];
    assert_eq!(found[0].program, found[1].program);
    // One copy, and the app's link to it.
    let bins = std::fs::read_dir(home.join(".localixd/bin")).unwrap();
    assert_eq!(bins.count(), 2);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_copy_of_the_persons_own_is_used_and_never_updated() {
    let dir = folder("daemon-own");
    let (private, public) = key(&dir);
    let releases = published(&dir, "0.2.0", "0.2.0", &private);
    let home = dir.join("home");
    let own = dir.join("npm/localixd");
    program(&own, "0.1.0");
    let daemon = keeper(&home, &releases, &public);
    let path = own.parent().unwrap().as_os_str().to_owned();
    let found = daemon
        .ready(Some(&path), &|_| panic!("nothing is installed"))
        .unwrap();
    assert_eq!((found.program, found.from), (own.clone(), Origin::Path));
    daemon.update();
    assert!(!home.join(".localixd").exists());
    assert_eq!(
        std::fs::read_to_string(&own).unwrap(),
        "#!/bin/sh\necho 0.1.0\n"
    );
    // One the person names is used as it is, whatever it says.
    let named = Daemon::new(Given {
        named: Some(dir.join("mine").into_os_string()),
        ..Given {
            home: Some(home),
            releases,
            key: public,
            system: Some(SYSTEM),
            named: None,
            needs: NEEDS,
        }
    });
    let found = named
        .ready(None, &|_| panic!("nothing is installed"))
        .unwrap();
    assert_eq!(
        (found.program, found.from),
        (dir.join("mine"), Origin::Named)
    );
    // One the person chose in Settings is used as it is too, and looked for without installing.
    let chosen_program = dir.join("chosen");
    let chosen = Daemon::new(Given {
        home: Some(dir.join("home")),
        releases: String::new(),
        key: String::new(),
        system: Some(SYSTEM),
        named: None,
        needs: NEEDS,
    });
    let picked = chosen_program.clone();
    chosen.chosen_by(Arc::new(move || Some(picked.clone())));
    let found = chosen.look(None).unwrap();
    assert_eq!(
        (found.program, found.from),
        (chosen_program, Origin::Chosen)
    );
    assert_eq!(
        chosen.told().used.map(|used| used.from),
        Some(Origin::Chosen)
    );
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn the_kept_copy_is_brought_up_to_date_and_a_failure_is_told() {
    let dir = folder("daemon-update");
    let (private, public) = key(&dir);
    let home = dir.join("home");
    let bins = home.join(".localixd/bin");
    program(&bins.join("localixd-0.1.0"), "0.1.0");
    let link = home.join(".local/bin/localixd");
    std::fs::create_dir_all(link.parent().unwrap()).unwrap();
    std::os::unix::fs::symlink(bins.join("localixd-0.1.0"), &link).unwrap();
    let releases = published(&dir, "0.1.1", "0.1.1", &private);
    let daemon = keeper(&home, &releases, &public);
    let heard = Arc::new(Mutex::new(0));
    let counted = Arc::clone(&heard);
    daemon.on_change(Arc::new(move || *counted.lock().unwrap() += 1));
    daemon.update();
    assert_eq!(
        std::fs::read_link(&link).unwrap(),
        bins.join("localixd-0.1.1")
    );
    assert!(
        bins.join("localixd-0.1.0").is_file(),
        "the one before is kept"
    );
    // The app's own link moves too: a daemon started through either follows it and retires.
    assert_eq!(
        std::fs::read_link(bins.join("localixd")).unwrap(),
        Path::new("localixd-0.1.1")
    );
    assert_eq!(daemon.told().failed, None);
    // Found through the link on the PATH: the copy the app keeps.
    let path = link.parent().unwrap().as_os_str().to_owned();
    let found = daemon.ready(Some(&path), &|_| {}).unwrap();
    assert_eq!(
        (found.version, found.from),
        (Some(Version(0, 1, 1)), Origin::Kept)
    );
    // A release that is not the key's is not installed, and Settings is told why.
    let strange = dir.join("stranger");
    std::fs::create_dir_all(&strange).unwrap();
    let (stranger, _) = key(&strange);
    published(&dir, "0.1.2", "0.1.2", &stranger);
    daemon.update();
    let failed = daemon.told().failed.unwrap();
    assert!(
        failed.starts_with("localixd 0.1.2 could not be installed: "),
        "{failed}"
    );
    assert_eq!(
        std::fs::read_link(&link).unwrap(),
        bins.join("localixd-0.1.1")
    );
    assert!(*heard.lock().unwrap() >= 2);
    std::fs::remove_dir_all(&dir).unwrap();
}

/// A chat opening looks for a newer release only where the person lets updates be made for them,
/// and not again within the hour of the last look.
#[test]
fn a_chat_opening_looks_only_when_updates_are_wanted_and_not_twice_an_hour() {
    let dir = folder("daemon-soon");
    let home = dir.join("home");
    let daemon = Arc::new(keeper(&home, "file:///nowhere", ""));
    // Not told the person's setting (a test's windows): it never looks.
    daemon.update_soon();
    assert!(crate::lock(&daemon.checked).is_none());
    let wanted = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let read = Arc::clone(&wanted);
    daemon.wanted_when(Arc::new(move || {
        read.load(std::sync::atomic::Ordering::SeqCst)
    }));
    daemon.update_soon();
    assert!(crate::lock(&daemon.checked).is_none());
    // Looked once it is wanted; the hour after, a chat opening looks no more.
    let earlier = Instant::now();
    *crate::lock(&daemon.checked) = Some(earlier);
    wanted.store(true, std::sync::atomic::Ordering::SeqCst);
    daemon.update_soon();
    assert_eq!(*crate::lock(&daemon.checked), Some(earlier));
    std::fs::remove_dir_all(&dir).unwrap();
}

/// What the keeper tells says an install while it runs, and no more once it is done: the window's
/// status bar draws it from there.
#[test]
fn an_update_is_told_while_it_installs() {
    let dir = folder("daemon-installing");
    let (private, public) = key(&dir);
    let home = dir.join("home");
    program(&home.join(".localixd/bin/localixd-0.1.0"), "0.1.0");
    let releases = published(&dir, "0.1.1", "0.1.1", &private);
    let daemon = Arc::new(keeper(&home, &releases, &public));
    let seen = Arc::new(Mutex::new(vec![]));
    let (watched, noted) = (Arc::downgrade(&daemon), Arc::clone(&seen));
    daemon.on_change(Arc::new(move || {
        if let Some(daemon) = watched.upgrade() {
            noted.lock().unwrap().push(daemon.told().installing);
        }
    }));
    daemon.update();
    assert_eq!(*seen.lock().unwrap(), vec![Some(Version(0, 1, 1)), None]);
    assert_eq!(daemon.told().installing, None);
    std::fs::remove_dir_all(&dir).unwrap();
}

/// What a test release's program runs (given as what `published` echoes first): each run's
/// program and arguments written to `record`, its version said, and `browsers` refused with an
/// error unless it `knows` that command (a release older than it).
fn recording(version: &str, record: &Path, knows: bool) -> String {
    let refuse = if knows {
        ""
    } else {
        "[ \"$1\" = browsers ] && exit 2\n"
    };
    let record = record.display();
    format!("\"\" >/dev/null\necho \"$0 $*\" >> '{record}'\n{refuse}echo {version}")
}

/// The `browsers` runs `record` holds, as `<program> browsers`.
fn browsers_ran(record: &Path) -> Vec<String> {
    let ran = std::fs::read_to_string(record).unwrap_or_default();
    (ran.lines())
        .filter(|line| line.ends_with(" browsers"))
        .map(str::to_owned)
        .collect()
}

/// Each install and update the app makes ends as localixd's own installer ends: the program a
/// chat starts is run with `browsers`, so Localix Code for Chrome can start it too. A release
/// older than that command refuses it, and the install stands.
#[test]
fn each_install_and_update_lets_the_browsers_start_the_copy() {
    let dir = folder("daemon-browsers");
    let (private, public) = key(&dir);
    let record = dir.join("ran");
    let says = recording("0.1.0", &record, false);
    let releases = published(&dir, "0.1.0", &says, &private);
    let home = dir.join("home");
    let daemon = keeper(&home, &releases, &public);
    let found = daemon.ready(None, &|_| {}).unwrap();
    assert_eq!(found.version, Some(Version(0, 1, 0)));
    let link = home.join(".localixd/bin/localixd");
    let through_link = format!("{} browsers", link.display());
    assert_eq!(browsers_ran(&record), vec![through_link.clone()]);
    published(&dir, "0.1.1", &recording("0.1.1", &record, true), &private);
    daemon.update();
    assert_eq!(daemon.told().failed, None);
    assert_eq!(
        browsers_ran(&record),
        vec![through_link.clone(), through_link]
    );
    std::fs::remove_dir_all(&dir).unwrap();
}

/// An update the person asks for (a chat's Install for a localixd too old for it) says what it
/// came to: a newer copy installed, or none newer than the copy kept, so nothing to install.
#[test]
fn an_update_asked_for_says_whether_a_newer_copy_was_installed() {
    let dir = folder("daemon-update-now");
    let (private, public) = key(&dir);
    let home = dir.join("home");
    let releases = published(&dir, "0.1.0", "0.1.0", &private);
    let daemon = keeper(&home, &releases, &public);
    // Nothing kept yet: the next link installs it.
    assert_eq!(daemon.update(), Updated::NotKept);
    daemon.ready(None, &|_| {}).unwrap();
    assert_eq!(daemon.update(), Updated::Newest(Version(0, 1, 0)));
    published(&dir, "0.1.1", "0.1.1", &private);
    assert_eq!(daemon.update(), Updated::Installed(Version(0, 1, 1)));
    // A release that is not the key's is not installed, and the chat is told why.
    let strange = dir.join("stranger");
    std::fs::create_dir_all(&strange).unwrap();
    let (stranger, _) = key(&strange);
    published(&dir, "0.1.2", "0.1.2", &stranger);
    let Updated::Failed(why) = daemon.update() else {
        panic!("a release of another key is installed");
    };
    assert!(
        why.starts_with("localixd 0.1.2 could not be installed: "),
        "{why}"
    );
    std::fs::remove_dir_all(&dir).unwrap();
}
