//! What a device may do: the grant `access.toml` gives a device, case by case (the folders' real
//! paths are the caller's `real`, so the case that reads links reads them here with the system).

use localixd_config::access::{AccessConfig, BuiltIn, Reals, absolute_folder};
use localixd_contracts::access::{AskTarget, Capability, Decision, DeviceGrant, PathFlavor};
use localixd_contracts::ids::{DeviceId, HarnessId};
use localixd_contracts::time::Date;

const HOME: &str = "/home/me";

fn home(folder: &str) -> String {
    absolute_folder(folder, HOME, PathFlavor::Posix)
}

/// Folders read on a Unix machine whose home is [`HOME`], links not followed.
pub(super) const POSIX: Reals<'static> = Reals {
    paths: PathFlavor::Posix,
    real: &home,
};

pub(super) fn id(text: &str) -> DeviceId {
    DeviceId::try_from(text.to_owned()).unwrap()
}

pub(super) fn day(text: &str) -> Date {
    Date::try_from(text.to_owned()).unwrap()
}

fn grant(text: &str, device: &str) -> Option<DeviceGrant> {
    AccessConfig::parse(text)
        .unwrap()
        .grant_for(&id(device), &day("2026-11-22"), POSIX)
}

fn known(text: &str, device: &str) -> DeviceGrant {
    grant(text, device).unwrap_or_else(|| panic!("no grant for {device}"))
}

fn folder(path: &str) -> AskTarget {
    AskTarget {
        folder: Some(path.to_owned()),
        harness: None,
    }
}

fn harness(name: &str) -> AskTarget {
    AskTarget {
        folder: None,
        harness: Some(HarnessId::try_from(name.to_owned()).unwrap()),
    }
}

#[test]
fn a_built_in_profile_allows_its_capabilities_and_refuses_the_rest() {
    let grant = known("[devices.phone]\nprofile = \"chat\"\n", "phone");
    assert_eq!(
        grant.decisions.of(Capability::SessionsPrompt),
        Decision::Allow
    );
    assert_eq!(grant.decisions.of(Capability::McpLocal), Decision::Deny);
    assert_eq!(
        grant.decisions.of(Capability::DevicesManage),
        Decision::Deny
    );
}

/// "the person's sign-in is the owner's to change, as the devices are: `full` reads where it
/// stands and may not begin, cancel or end it"
#[test]
fn full_may_not_manage_the_account_or_the_devices() {
    let full = known("[devices.laptop]\nprofile = \"full\"\n", "laptop");
    for capability in [Capability::AccountManage, Capability::DevicesManage] {
        assert_eq!(
            full.decisions.of(capability),
            Decision::Deny,
            "{capability:?}"
        );
    }
    assert_eq!(
        full.decisions.of(Capability::SessionsStart),
        Decision::Allow
    );
}

#[test]
fn deny_wins_over_ask_and_ask_over_allow_wherever_each_is_said() {
    let text = "[profiles.mine]\nextends = \"full\"\nask = [\"sessions.delete\"]\n\n\
                [devices.tab]\nprofile = \"mine\"\ndeny = [\"sessions.delete\"]\n\
                ask = [\"sessions.prompt\"]\n";
    let grant = known(text, "tab");
    assert_eq!(
        grant.decisions.of(Capability::SessionsDelete),
        Decision::Deny
    );
    assert_eq!(
        grant.decisions.of(Capability::SessionsPrompt),
        Decision::Ask
    );
    assert_eq!(
        grant.decisions.of(Capability::SessionsRead),
        Decision::Allow
    );
}

#[test]
fn a_devices_folders_count_only_inside_its_profiles_with_tilde_as_the_home() {
    let text = "[profiles.work]\nextends = \"chat\"\nfolders = [\"~/code\"]\n\n\
                [devices.phone]\nprofile = \"work\"\nfolders = [\"~/code/site\", \"/etc\"]\n";
    let grant = known(text, "phone");
    assert_eq!(grant.folders, Some(vec!["/home/me/code/site".to_owned()]));
    let start = Capability::SessionsStart;
    assert_eq!(
        grant.decide(start, &folder("/home/me/code/site/app")),
        Decision::Allow
    );
    assert_eq!(
        grant.decide(start, &folder("/home/me/code")),
        Decision::Deny
    );
    assert_eq!(
        grant.decide(start, &folder("/home/me/code/site-other")),
        Decision::Deny
    );
}

#[test]
fn harnesses_scope_the_scoped_capabilities_alone() {
    let grant = known(
        "[devices.phone]\nprofile = \"full\"\nharnesses = [\"alpha\"]\n",
        "phone",
    );
    assert_eq!(
        grant.decide(Capability::SessionsStart, &harness("beta")),
        Decision::Deny
    );
    assert_eq!(
        grant.decide(Capability::SessionsStart, &harness("alpha")),
        Decision::Allow
    );
    assert_eq!(
        grant.decide(Capability::SessionsCancel, &harness("beta")),
        Decision::Allow
    );
}

#[test]
fn an_unknown_expired_or_badly_profiled_device_gets_nothing() {
    let text = "[devices.old]\nprofile = \"chat\"\nexpires = \"2026-01-01\"\n\n\
                [devices.odd]\nprofile = \"nobody\"\n\n\
                [devices.ext]\nprofile = \"mine\"\n\n\
                [profiles.mine]\nextends = \"nobody\"\n";
    assert!(grant(text, "stranger").is_none());
    assert!(grant(text, "old").is_none());
    assert!(grant(text, "odd").is_none());
    assert!(grant(text, "ext").is_none());
}

#[test]
fn a_device_expires_after_its_day_not_on_it() {
    let text = "[devices.old]\nprofile = \"chat\"\nexpires = \"2026-11-22\"\n";
    assert!(grant(text, "old").is_some());
}

// A symbolic link on Windows needs Developer Mode or an administrator: the folder through a
// link is a Unix case.
#[cfg(unix)]
#[test]
fn a_grants_folders_are_read_by_their_real_path_once_with_the_file() {
    let root = std::env::temp_dir().join(format!("grants-{}", std::process::id()));
    std::fs::create_dir_all(root.join("code")).unwrap();
    let root = std::fs::canonicalize(&root).unwrap();
    let linked = root.join("linked");
    drop(std::fs::remove_file(&linked));
    std::os::unix::fs::symlink("code", &linked).unwrap();
    let base = root.display().to_string();
    let real = |folder: &str| {
        let at = absolute_folder(folder, &base, PathFlavor::Posix);
        std::fs::canonicalize(&at).map_or(at, |path| path.display().to_string())
    };
    let config = AccessConfig::parse(
        "[devices.phone]\nprofile = \"chat\"\nfolders = [\"~/linked\", \"~/gone\"]\n",
    )
    .unwrap();
    assert_eq!(config.folders(), vec!["~/linked", "~/gone"]);
    let grant = config
        .grant_for(
            &id("phone"),
            &day("2026-11-22"),
            Reals {
                paths: PathFlavor::Posix,
                real: &real,
            },
        )
        .unwrap();
    assert_eq!(
        grant.folders,
        Some(vec![format!("{base}/code"), format!("{base}/gone")])
    );
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn the_owner_may_do_everything_but_a_shell_and_local_may_do_everything_until_listed() {
    let owner = DeviceGrant::owner();
    // A shell in a terminal is allowed only where a grant names it (S1), the owner profile's too;
    // using the computer likewise (LXD-043).
    let named_only = [
        Capability::TerminalsShell,
        Capability::ComputerUse,
        Capability::ComputerLocked,
    ];
    for each in Capability::ALL {
        let allowed = owner.decisions.of(each) == Decision::Allow;
        assert_eq!(allowed, !named_only.contains(&each), "{each:?}");
    }
    // The person at this machine reaches the daemon only through its 0600 socket (S4): what
    // connects there already runs as them, so a shell is theirs until `access.toml` lists `local`.
    // Using the computer is not: a program on the socket is not the person at the machine.
    let today = day("2026-11-22");
    let local = AccessConfig::default().local_grant(&today, POSIX).unwrap();
    assert_eq!(local, DeviceGrant::local());
    for each in Capability::ALL {
        let computer = matches!(each, Capability::ComputerUse | Capability::ComputerLocked);
        let expected = if computer {
            Decision::Deny
        } else {
            Decision::Allow
        };
        assert_eq!(local.decisions.of(each), expected, "{each:?}");
    }
    let listed = AccessConfig::parse("[devices.local]\nprofile = \"viewer\"\n").unwrap();
    let viewer = listed.local_grant(&today, POSIX).unwrap();
    assert_eq!(
        viewer.decisions.of(Capability::SessionsStart),
        Decision::Deny
    );
    assert!(
        BuiltIn::ALL
            .iter()
            .all(|each| BuiltIn::named(each.name()) == Some(*each))
    );
}

#[test]
fn this_machines_browser_has_chats_in_its_folder_alone_until_the_file_lists_it() {
    let today = day("2026-11-22");
    let chats = "/home/me/.localix/chrome";
    let browser = AccessConfig::default()
        .browser_grant(&today, POSIX, chats)
        .unwrap();
    assert_eq!(browser, DeviceGrant::browser(chats.to_owned()));
    assert_eq!(browser.device, DeviceId::browser());
    let inside = folder("/home/me/.localix/chrome/2026-12-07-a1b2");
    for allowed in [
        Capability::SessionsStart,
        Capability::SessionsPrompt,
        Capability::FilesWrite,
    ] {
        assert_eq!(
            browser.decide(allowed, &inside),
            Decision::Allow,
            "{allowed:?}"
        );
        assert_eq!(
            browser.decide(allowed, &folder("/home/me")),
            Decision::Deny,
            "{allowed:?} outside its folder"
        );
    }
    for refused in [
        Capability::TerminalsShell,
        Capability::FsBrowse,
        Capability::GitWrite,
        Capability::AgentsLogin,
        Capability::McpLocal,
        Capability::DaemonUpdate,
        Capability::DevicesManage,
    ] {
        assert_eq!(
            browser.decide(refused, &inside),
            Decision::Deny,
            "{refused:?}"
        );
    }
    // The person may narrow it, or let it do more, in `access.toml` as any device.
    let listed = AccessConfig::parse("[devices.browser]\nprofile = \"viewer\"\n").unwrap();
    let viewer = listed.browser_grant(&today, POSIX, chats).unwrap();
    assert_eq!(
        viewer.decisions.of(Capability::SessionsStart),
        Decision::Deny
    );
}

#[test]
fn the_ask_timeout_is_the_files_or_a_minute() {
    assert_eq!(AccessConfig::default().ask_timeout_seconds(), 60);
    let set = AccessConfig::parse("[defaults]\nask_timeout_seconds = 5\n").unwrap();
    assert_eq!(set.ask_timeout_seconds(), 5);
}

#[test]
fn a_windows_grant_holds_its_folders_by_component_whatever_the_case() {
    let home = |folder: &str| absolute_folder(folder, r"C:\Users\Me", PathFlavor::Windows);
    assert_eq!(home(r"~\code\.\site\"), r"C:\Users\Me\code\site");
    assert_eq!(home("~/code"), r"C:\Users\Me\code");
    let toml = "[profiles.mine]\nextends = \"chat\"\nfolders = [\"~\\\\code\"]\n\n\
                [devices.phone]\nprofile = \"mine\"\nfolders = [\"c:/users/me/CODE/site\", \"D:\\\\x\"]\n";
    let grant = AccessConfig::parse(toml)
        .unwrap()
        .grant_for(
            &id("phone"),
            &day("2026-11-22"),
            Reals {
                paths: PathFlavor::Windows,
                real: &home,
            },
        )
        .unwrap();
    // The device's folders count only inside its profile's: `D:\x` is outside `~\code`.
    assert_eq!(
        grant.folders,
        Some(vec![r"C:\users\me\CODE\site".to_owned()])
    );
    let start = Capability::SessionsStart;
    assert_eq!(
        grant.decide(start, &folder(r"C:\Users\Me\Code\Site\app")),
        Decision::Allow
    );
    assert_eq!(
        grant.decide(start, &folder(r"C:\Users\Me\Code\Site2")),
        Decision::Deny
    );
}
