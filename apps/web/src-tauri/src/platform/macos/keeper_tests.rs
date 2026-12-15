//! Tests of the keeper, against a home and a release folder of the test's own under the
//! temporary folder (never the person's `~/.localixd`), signed with a throwaway key: installed
//! when missing, one install shared, a copy of the person's used as it is, only the copy in
//! localixd's home brought up to date, and never a daemon older than the page needs.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::path::Path;
use std::sync::Arc;

use super::fetched::tests::{SYSTEM, key, published};
use super::*;
use crate::platform::macos::keeper::run::tests::folder;

/// The oldest localixd these tests' page speaks to.
const NEEDS: Version = Version(0, 1, 0);

/// A keeper of `home`, reading the releases at `releases` signed with `key`, whose page needs
/// [`NEEDS`].
fn keeper(home: &Path, releases: &str, key: &str) -> Keeper {
    needing(home, releases, key, NEEDS)
}

/// A keeper whose page needs localixd `needs` or newer.
fn needing(home: &Path, releases: &str, key: &str, needs: Version) -> Keeper {
    Keeper::new(Given {
        home: Some(home.to_path_buf()),
        releases: releases.to_string(),
        key: key.to_string(),
        system: Some(SYSTEM),
        named: None,
        needs,
    })
}

/// A program at `path` that says `version`.
fn program(path: &Path, version: &str) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, format!("#!/bin/sh\necho {version}\n")).unwrap();
    let mut mode = std::fs::metadata(path).unwrap().permissions();
    std::os::unix::fs::PermissionsExt::set_mode(&mut mode, 0o755);
    std::fs::set_permissions(path, mode).unwrap();
}

#[test]
fn a_connection_with_no_localixd_installs_the_latest_and_the_next_finds_it() {
    let dir = folder("daemon-missing");
    let (private, public) = key(&dir);
    let releases = published(&dir, "0.1.0", "0.1.0", &private);
    let home = dir.join("home");
    let daemon = keeper(&home, &releases, &public);
    // Looking never installs: there is no copy until a connection asks for one.
    assert_eq!(daemon.look(None), None);
    assert!(!home.join(".localixd").exists());
    let found = daemon.ready(None).unwrap();
    // Started through the app's link to the copy, which a shared daemon follows to the next one.
    assert_eq!(found.program, home.join(".localixd/bin/localixd"));
    let link = std::fs::read_link(&found.program).unwrap();
    assert_eq!(link, Path::new("localixd-0.1.0"));
    assert_eq!((found.version, found.from), (Some(NEEDS), Origin::Kept));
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
    // The next connection finds it, and installs nothing.
    let made = std::fs::metadata(home.join(".localixd/bin/localixd-0.1.0")).unwrap();
    assert_eq!(daemon.ready(None).unwrap(), found);
    let again = std::fs::metadata(home.join(".localixd/bin/localixd-0.1.0")).unwrap();
    assert_eq!(made.modified().unwrap(), again.modified().unwrap());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn two_connections_at_once_share_one_install() {
    let dir = folder("daemon-shared");
    let (private, public) = key(&dir);
    let releases = published(&dir, "0.1.0", "0.1.0", &private);
    let home = dir.join("home");
    let daemon = Arc::new(keeper(&home, &releases, &public));
    let connect = |name: &str| {
        let daemon = Arc::clone(&daemon);
        std::thread::Builder::new()
            .name(name.into())
            .spawn(move || daemon.ready(None).unwrap())
            .unwrap()
    };
    let (first, second) = (connect("first-link"), connect("second-link"));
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
    let found = daemon.ready(Some(&path)).unwrap();
    assert_eq!((found.program, found.from), (own.clone(), Origin::Path));
    daemon.update();
    assert!(!home.join(".localixd").exists());
    assert_eq!(
        std::fs::read_to_string(&own).unwrap(),
        "#!/bin/sh\necho 0.1.0\n"
    );
    // One the person names is used as it is, whatever it says.
    let named = Keeper::new(Given {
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
    let found = named.ready(None).unwrap();
    assert_eq!(
        (found.program, found.from),
        (dir.join("mine"), Origin::Named)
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
    let found = daemon.ready(Some(&path)).unwrap();
    assert_eq!(
        (found.version, found.from),
        (Some(Version(0, 1, 1)), Origin::Kept)
    );
    // A release that is not the key's is not installed, and the page is told why.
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

/// A connection opening looks for a newer release, but not again within the hour of the last
/// look.
#[test]
fn a_connection_opening_looks_not_twice_an_hour() {
    let dir = folder("daemon-soon");
    let home = dir.join("home");
    let daemon = Arc::new(keeper(&home, "file:///nowhere", ""));
    let earlier = Instant::now();
    *held(&daemon.checked) = Some(earlier);
    daemon.update_soon();
    assert_eq!(*held(&daemon.checked), Some(earlier));
    std::fs::remove_dir_all(&dir).unwrap();
}

/// The first look as the app starts is told while it runs, and says what it found; it installs
/// nothing.
#[test]
fn the_first_look_is_told_while_it_runs_and_installs_nothing() {
    let dir = folder("daemon-first-look");
    let home = dir.join("home");
    program(&home.join(".localixd/bin/localixd-0.1.0"), "0.1.0");
    let daemon = keeper(&home, "file:///nowhere", "");
    daemon.tell(|told| told.looking = true);
    assert!(daemon.told().looking);
    let found = daemon.first_look(None).unwrap();
    // The app's link is made to the copy that was there, and the copy is the one kept.
    assert_eq!(found.program, home.join(".localixd/bin/localixd"));
    assert_eq!(
        (found.version, found.from),
        (Some(Version(0, 1, 0)), Origin::Kept)
    );
    let told = daemon.told();
    assert_eq!((told.looking, told.used), (false, Some(found)));
    let empty = keeper(&dir.join("empty"), "file:///nowhere", "");
    assert_eq!(empty.first_look(None), None);
    assert!(!dir.join("empty").exists());
    std::fs::remove_dir_all(&dir).unwrap();
}

/// What the keeper tells says an install while it runs, and no more once it is done: the page
/// draws it from there.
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
/// connection starts is run with `browsers`, so Localix Code for Chrome can start it too. A release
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
    let found = daemon.ready(None).unwrap();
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

/// An update the person asks for (the page's Update) says what it
/// came to: a newer copy installed, or none newer than the copy kept, so nothing to install.
#[test]
fn an_update_asked_for_says_whether_a_newer_copy_was_installed() {
    let dir = folder("daemon-update-now");
    let (private, public) = key(&dir);
    let home = dir.join("home");
    let releases = published(&dir, "0.1.0", "0.1.0", &private);
    let daemon = keeper(&home, &releases, &public);
    // Nothing kept yet: the next connection installs it.
    assert_eq!(daemon.update(), Updated::NotKept);
    daemon.ready(None).unwrap();
    assert_eq!(daemon.update(), Updated::Newest(Version(0, 1, 0)));
    published(&dir, "0.1.1", "0.1.1", &private);
    assert_eq!(daemon.update(), Updated::Installed(Version(0, 1, 1)));
    // A release that is not the key's is not installed, and the page is told why.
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

// A copy older than the page needs is replaced by the version it needs, also while the latest
// release is older still (a release of the app needs its daemon released first, but the app
// never installs a daemon older than its contract).
#[test]
fn an_older_copy_is_replaced_by_the_version_the_page_needs_not_an_older_latest() {
    let dir = folder("daemon-needed");
    let (private, public) = key(&dir);
    published(&dir, "0.2.0", "0.2.0", &private);
    let releases = published(&dir, "0.1.0", "0.1.0", &private);
    let home = dir.join("home");
    program(&home.join(".localixd/bin/localixd-0.1.0"), "0.1.0");
    let daemon = needing(&home, &releases, &public, Version(0, 2, 0));
    let found = daemon.ready(None).unwrap();
    assert_eq!(found.version, Some(Version(0, 2, 0)));
    let link = std::fs::read_link(&found.program).unwrap();
    assert_eq!(link, Path::new("localixd-0.2.0"));
    std::fs::remove_dir_all(&dir).unwrap();
}

/// The latest release older than the oldest localixd this client works with is never put in
/// place by an update: the copy kept stays, and the reason is said (no dot: nothing failed).
#[test]
fn an_update_never_installs_a_release_older_than_the_page_needs() {
    let dir = folder("daemon-no-downgrade");
    let (private, public) = key(&dir);
    let releases = published(&dir, "0.1.5", "0.1.5", &private);
    let home = dir.join("home");
    program(&home.join(".localixd/bin/localixd-0.1.0"), "0.1.0");
    let daemon = needing(&home, &releases, &public, Version(0, 2, 0));
    let Updated::Failed(why) = daemon.update() else {
        panic!("a release older than the page needs is installed");
    };
    assert_eq!(
        why,
        "localixd 0.1.5 is the latest release, older than 0.2.0, the oldest this app works with: \
         it is not installed"
    );
    assert!(!home.join(".localixd/bin/localixd-0.1.5").exists());
    assert_eq!(daemon.told().failed, None);
    std::fs::remove_dir_all(&dir).unwrap();
}
