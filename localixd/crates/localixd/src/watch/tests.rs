//! An install folder followed (`WatchCall::FollowInstall`): a change there reaches the shell as
//! `WatchEvent::Install` naming the folder as it was followed; once let go, nothing more. And
//! access followed past the last day of a device's access, on a wall clock the case sets, and
//! where its files cannot be read as that day ends, as they change or as they are first followed.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a failed assertion is the test's failure"
)]

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use localixd_contracts::time::{Date, Timestamp};
use localixd_core::{Input, WatchCall, WatchEvent};
use tokio::sync::mpsc;
use tokio::time::Instant;

use super::{AccessFollow, Effect, Follower, Order, Task, WatchLink, ends};
use crate::adapters::Accepted;
use crate::log::Logger;
use crate::shell::Mail;

/// How many writes a case makes before it fails, and how long it waits on each: the machine's
/// watch arms a moment after it is asked, and a change before it is not heard.
const TRIES: u32 = 10;
const HEARD_WITHIN: Duration = Duration::from_secs(1);

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_change_in_an_install_folder_is_told_by_the_folder_followed() {
    let folder = tempfile::tempdir().unwrap();
    let place = folder.path().to_string_lossy().into_owned();
    let (mailbox, mut mail) = mpsc::channel(16);
    let link = WatchLink::start(mailbox);
    link.call(WatchCall::FollowInstall {
        place: place.clone(),
    })
    .await;
    let mut heard = None;
    for tried in 0..TRIES {
        std::fs::write(folder.path().join(format!("agent-{tried}")), "x").unwrap();
        if let Ok(Some(Mail::Input(input))) = tokio::time::timeout(HEARD_WITHIN, mail.recv()).await
        {
            heard = Some(input);
            break;
        }
    }
    let Some(Input::Watch(WatchEvent::Install { place: told })) = heard else {
        panic!("no install change heard: {heard:?}");
    };
    assert_eq!(told, place);
    link.call(WatchCall::UnfollowInstall { place }).await;
}

/// The case's wall clock.
static WALL: AtomicU64 = AtomicU64::new(0);

fn wall() -> u64 {
    WALL.load(Ordering::SeqCst)
}

fn set_wall(to: &str) {
    let moment = Timestamp::try_from(to.to_owned()).unwrap();
    WALL.store(moment.unix_millis().unwrap(), Ordering::SeqCst);
}

fn follow(home: &Path) -> AccessFollow {
    AccessFollow {
        home: home.to_owned(),
        env: BTreeMap::new(),
        log: Logger::from_env(None),
        serve: true,
        kept: None,
        wall,
    }
}

/// The first grants told within `within` that do not let `device` in, as their devices.
async fn told_without(
    device: &str,
    mail: &mut mpsc::Receiver<Mail<Accepted>>,
    within: Duration,
) -> Option<Vec<String>> {
    let heard = async {
        while let Some(mail) = mail.recv().await {
            let Mail::Input(Input::Grants(grants)) = mail else {
                panic!("something else than grants");
            };
            let devices: Vec<String> = (grants.iter())
                .map(|grant| grant.device.to_string())
                .collect();
            if !devices.iter().any(|each| each == device) {
                return devices;
            }
        }
        panic!("the watches' task ended");
    };
    tokio::time::timeout(within, heard).await.ok()
}

/// "a device let in until a day loses its connections as that day ends in UTC, as if revoked,
/// with no file changed"; a clock that has not come to it yet (a computer that slept, a clock set
/// back) is waited for again.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_devices_last_day_over_the_grants_are_told_without_it() {
    let home = tempfile::tempdir().unwrap();
    let access = "[devices.guest]\nprofile = \"chat\"\nexpires = \"2026-12-22\"\n\
                  [devices.later]\nprofile = \"chat\"\nexpires = \"9999-12-31\"\n";
    std::fs::write(home.path().join("access.toml"), access).unwrap();
    set_wall("2026-12-22T23:59:59.800Z");
    let (mailbox, mut mail) = mpsc::channel(16);
    let link = WatchLink::start(mailbox);
    link.follow_access(follow(home.path())).await;
    // 200 ms pass and this clock stands: the day is not over, and guest stays.
    let early = told_without("guest", &mut mail, HEARD_WITHIN).await;
    assert_eq!(early, None, "the day is not over");
    set_wall("2026-12-23T00:00:00.000Z");
    let within = HEARD_WITHIN * 5;
    let told = told_without("guest", &mut mail, within).await;
    let devices = told.expect("no grants were told as the day ended");
    assert!(devices.contains(&"later".to_owned()), "{devices:?}");
    // A last day thousands of years away is waited for as any other: the watch goes on.
    std::fs::write(home.path().join("access.toml"), "").unwrap();
    let told = told_without("later", &mut mail, within).await;
    assert!(told.is_some(), "the watch went on");
}

/// The files of a device whose last day is 22 December, and the watches' task as that day has
/// ended, access followed with no machine watch open: nothing but the timer has it read again.
fn as_the_day_ended(home: &Path) -> Task {
    let access = "[devices.guest]\nprofile = \"chat\"\nexpires = \"2026-12-22\"\n";
    std::fs::write(home.join("access.toml"), access).unwrap();
    let wall = || {
        let moment = Timestamp::try_from("2026-12-23T00:00:00.000Z".to_owned()).unwrap();
        moment.unix_millis().unwrap()
    };
    let (reports, _) = mpsc::channel(1);
    let (found, _) = mpsc::channel(1);
    let mut task = Task::new(reports, found);
    let key = (task.watches).watch_names(&home.to_string_lossy(), &mut Vec::new());
    let follow = AccessFollow {
        wall,
        ..follow(home)
    };
    task.followers.insert(key, Follower::Access(follow));
    let day = Date::try_from("2026-12-22".to_owned()).unwrap();
    task.ends = ends::Ends::of(&day, wall());
    task
}

/// "files that cannot be read as a device's last day ends are read again a while later", with no
/// file changed: the device's connections still end.
#[tokio::test(start_paused = true)]
async fn access_that_cannot_be_read_as_a_day_ends_is_read_again() {
    let home = tempfile::tempdir().unwrap();
    let mut task = as_the_day_ended(home.path());
    let (access, aside) = (home.path().join("access.toml"), home.path().join("aside"));
    // A folder in the file's place: the system refuses the reading, as when it has no
    // descriptor to give.
    std::fs::rename(&access, &aside).unwrap();
    std::fs::create_dir(&access).unwrap();
    let mut waits = Vec::with_capacity(8);
    for _ in 0..8 {
        task.day_over().await;
        assert!(task.pending.is_empty(), "nothing was read to tell");
        let ends = (task.ends.as_ref()).expect("the end of the day is waited for no more");
        waits.push(ends.at.duration_since(Instant::now()).as_secs());
    }
    assert_eq!(waits, [1, 2, 4, 8, 16, 32, 60, 60]);
    std::fs::remove_dir(&access).unwrap();
    std::fs::rename(&aside, &access).unwrap();
    task.day_over().await;
    let Some(Input::Grants(grants)) = task.pending.pop_front() else {
        panic!("no grants were told once the files read");
    };
    assert!(grants.iter().all(|grant| grant.device.as_str() != "guest"));
    assert!(task.ends.is_none(), "no last day is left");
}

/// A file that does not parse is not asked about again (E5): correcting it is a change, and the
/// watch reads it then.
#[tokio::test(start_paused = true)]
async fn access_that_does_not_parse_as_a_day_ends_waits_for_its_change() {
    let home = tempfile::tempdir().unwrap();
    let mut task = as_the_day_ended(home.path());
    std::fs::write(home.path().join("access.toml"), "[devices").unwrap();
    task.day_over().await;
    assert!(task.pending.is_empty() && task.ends.is_none());
}

/// Access's file replaced by a folder: the system refuses the reading, with nothing told as the
/// file is put back but by the timer, as no machine watch is open here.
fn unreadable(home: &Path) -> impl FnOnce() + use<> {
    let (access, aside) = (home.join("access.toml"), home.join("aside"));
    std::fs::rename(&access, &aside).unwrap();
    std::fs::create_dir(&access).unwrap();
    move || {
        std::fs::remove_dir(&access).unwrap();
        std::fs::rename(&aside, &access).unwrap();
    }
}

/// "files that cannot be read ... are read again a while later": as they are first followed, so a
/// day set in them before ends what it should.
#[tokio::test(start_paused = true)]
async fn access_that_cannot_be_read_as_it_is_first_followed_is_read_again() {
    let home = tempfile::tempdir().unwrap();
    let access = "[devices.guest]\nprofile = \"chat\"\nexpires = \"9999-12-30\"\n";
    std::fs::write(home.path().join("access.toml"), access).unwrap();
    let readable = unreadable(home.path());
    let (reports, _) = mpsc::channel(1);
    let (found, _) = mpsc::channel(1);
    let mut task = Task::new(reports, found);
    let order = Order::Access(follow(home.path()));
    task.on_order(order, &mut Vec::new()).await;
    let ends = (task.ends.as_ref()).expect("the files are read no more");
    assert_eq!(ends.at.duration_since(Instant::now()).as_secs(), 1);
    readable();
    task.day_over().await;
    assert!(matches!(task.pending.pop_front(), Some(Input::Grants(_))));
    assert!(task.ends.is_some(), "guest's last day is waited for");
}

/// The same as they change: a revoke written then reaches the connections open.
#[tokio::test(start_paused = true)]
async fn access_that_cannot_be_read_as_it_changes_is_read_again() {
    let home = tempfile::tempdir().unwrap();
    let mut task = as_the_day_ended(home.path());
    task.ends = None;
    let key = *task.followers.keys().next().unwrap();
    std::fs::write(home.path().join("access.toml"), "").unwrap();
    let readable = unreadable(home.path());
    let names = Some(vec!["access.toml".to_owned()]);
    let mut out = vec![Effect::Names { key, names }];
    task.carry(&mut out).await;
    assert!(task.pending.is_empty(), "nothing was read to tell");
    let ends = (task.ends.as_ref()).expect("the change is told no more");
    assert_eq!(ends.at.duration_since(Instant::now()).as_secs(), 1);
    task.day_over().await;
    let ends = (task.ends.as_ref()).expect("the change is told no more");
    assert_eq!(ends.at.duration_since(Instant::now()).as_secs(), 2);
    readable();
    task.day_over().await;
    let Some(Input::Grants(grants)) = task.pending.pop_front() else {
        panic!("no grants were told once the files read");
    };
    assert!(grants.iter().all(|grant| grant.device.as_str() != "guest"));
}
