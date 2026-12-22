//! `access.toml` read at start: the grant of `local`, the device of whoever holds the socket or
//! runs `acp` (the owner's while the file does not list it), the grant of `browser`, this
//! machine's browser, which comes through the socket too (its chats' folder alone while the file
//! does not list it), and what the core's access starts from. A file that does not parse is an error said whole, as `harnesses.toml` is. Each folder the
//! file names is read to its real path here, once, so the core's gate never reads the disk (P1).

use std::collections::BTreeMap;
use std::path::Path;
use std::time::Duration;

use localixd_config::access::{AccessConfig, Reals, absolute_folder};
use localixd_contracts::access::{Decision, Decisions, DeviceGrant, PathFlavor};
use localixd_contracts::ids::DeviceId;
use localixd_contracts::time::{Date, Timestamp};
use localixd_core::access::Settings;
use localixd_os::{Native, PathStyle, Places as _};

use crate::boot::BootError;
use crate::clock::unix_millis;

/// The file's name in the daemon's folder.
pub const ACCESS_FILE: &str = "access.toml";

/// Where this machine's browser keeps its chats, each in a folder of its own, under the person's
/// home: the one folder the device `browser` reaches while `access.toml` does not list it.
pub const BROWSER_CHATS: &str = "~/.localix/chrome";

/// The folder of this machine's browser's chats under `person`, the person's home, absolute.
#[must_use]
pub fn browser_chats_of(person: &str) -> String {
    absolute_folder(BROWSER_CHATS, person, paths())
}

/// How this machine writes a path, as the core and the grants are told it (R6: the system's
/// style is the edge's word, data above it).
#[must_use]
pub fn paths() -> PathFlavor {
    match Native::path_style() {
        PathStyle::Posix => PathFlavor::Posix,
        PathStyle::Windows => PathFlavor::Windows,
    }
}

/// What `access.toml` says now.
#[derive(Debug, Clone)]
pub struct AccessFile {
    config: AccessConfig,
    /// The person's home (`HOME`), for `~` in a folder: `~` means the person's home, never the
    /// daemon's folder.
    person: String,
    /// The day it was read, as `expires` is compared with; none for a clock the format cannot say
    /// (past the year 9999), when no device is let in.
    day: Option<Date>,
}

impl AccessFile {
    /// Reads `access.toml` in `home`; no file is no device listed.
    ///
    /// # Errors
    /// [`BootError::Read`] when it cannot be read, [`BootError::Config`] when it does not parse.
    pub fn read(home: &Path, env: &BTreeMap<String, String>) -> Result<Self, BootError> {
        Self::read_at(home, env, unix_millis())
    }

    /// [`AccessFile::read`] as of `millis` after the Unix epoch.
    pub(crate) fn read_at(
        home: &Path,
        env: &BTreeMap<String, String>,
        millis: u64,
    ) -> Result<Self, BootError> {
        Ok(Self {
            config: crate::boot::config(home.join(ACCESS_FILE), AccessConfig::parse)?,
            person: Native::home(env).unwrap_or("/").to_owned(),
            day: day_of(millis),
        })
    }

    /// The earliest last day of a device's access still to end.
    pub(crate) fn next_expiry(&self) -> Option<&Date> {
        self.config.next_expiry(self.day.as_ref()?)
    }

    /// A folder of the file by its real path: absolute, `~` as the person's home, links
    /// followed; one that does not exist stays as written.
    fn real(&self, folder: &str) -> String {
        let at = absolute_folder(folder, &self.person, paths());
        Native::real(Path::new(&at)).map_or(at, |real| real.to_string_lossy().into_owned())
    }

    /// What `ask` says of the file, given how a folder of it is read here.
    fn with_reals<T>(&self, ask: impl FnOnce(Reals<'_>) -> T) -> T {
        ask(Reals {
            paths: paths(),
            real: &|folder| self.real(folder),
        })
    }

    /// What the device `local` may do today. A `local` the file lists with a profile nobody
    /// knows, or expired, gets nothing: every capability refused.
    #[must_use]
    pub fn local(&self) -> DeviceGrant {
        self.grant(&DeviceId::local())
            .unwrap_or_else(|| nothing(DeviceId::local(), "This machine"))
    }

    /// The folder of this machine's browser's chats ([`BROWSER_CHATS`]), absolute.
    #[must_use]
    pub fn browser_chats(&self) -> String {
        browser_chats_of(&self.person)
    }

    /// What this machine's browser may do today. A `browser` the file lists with a profile
    /// nobody knows, or expired, gets nothing: every capability refused.
    #[must_use]
    pub fn browser(&self) -> DeviceGrant {
        self.grant(&DeviceId::browser())
            .unwrap_or_else(|| nothing(DeviceId::browser(), "This machine's browser"))
    }

    /// What the core's access starts from: the daemon's own folder by its real path, and how long
    /// an ask waits.
    #[must_use]
    pub fn settings(&self, home: &Path) -> Settings {
        let home = Native::real(home).unwrap_or_else(|_missing| home.to_path_buf());
        Settings {
            home: Some(home.to_string_lossy().into_owned()),
            paths: paths(),
            ask_timeout: Duration::from_secs(u64::from(self.config.ask_timeout_seconds())),
        }
    }
}

/// The grant of nothing: every capability refused.
fn nothing(device: DeviceId, name: &str) -> DeviceGrant {
    DeviceGrant {
        device,
        name: name.to_owned(),
        decisions: Decisions::all(Decision::Deny),
        folders: None,
        harnesses: None,
        no_role: None,
        paths: paths(),
    }
}

/// The day in UTC of a moment, `millis` after the Unix epoch; none past the year 9999.
pub(crate) fn day_of(millis: u64) -> Option<Date> {
    let moment = Timestamp::from_unix_millis(millis)?;
    Date::try_from(moment.as_str().get(..10)?.to_owned()).ok()
}

/// Today in UTC, as `access.toml`'s `expires` is compared with ([`day_of`]).
pub(crate) fn today() -> Option<Date> {
    day_of(unix_millis())
}

impl AccessFile {
    /// What `device` may do today (what `devices show` says): none for a device not listed, expired
    /// or of a profile nobody knows; `local` unlisted is the owner. Whether it still holds a token
    /// or a key is not asked.
    #[must_use]
    pub fn grant(&self, device: &DeviceId) -> Option<DeviceGrant> {
        let day = self.day.as_ref()?;
        self.with_reals(|reals| {
            if *device == DeviceId::local() {
                self.config.local_grant(day, reals)
            } else if *device == DeviceId::browser() {
                self.config.browser_grant(day, reals, &self.browser_chats())
            } else {
                self.config.grant_for(device, day, reals)
            }
        })
    }

    /// What a device of the account's trust log, named `name` there, may do today (`docs/trust.md`):
    /// its own listing when the file has one, else `[defaults] account_profile`, else no role.
    #[must_use]
    pub fn account_grant(&self, device: &DeviceId, name: &str) -> Option<DeviceGrant> {
        let day = self.day.as_ref()?;
        self.with_reals(|reals| self.config.account_grant(device, name, day, reals))
    }

    /// Every device let in today, with its grant: `local` first ([`AccessFile::local`]), then
    /// this machine's browser ([`AccessFile::browser`]), then each device the file lists whose profile is known and that has not expired. Whether a paired
    /// device still holds a token or a key is `devices.json`'s (`crate::devices::AccessView`).
    #[must_use]
    pub fn grants(&self) -> Vec<DeviceGrant> {
        let (local, browser) = (DeviceId::local(), DeviceId::browser());
        let listed = (self.config.devices.keys())
            .filter(|id| **id != local && **id != browser)
            .filter_map(|id| self.grant(id));
        [self.local(), self.browser()]
            .into_iter()
            .chain(listed)
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tilde_in_a_folder_is_the_persons_home() {
        let home = std::env::temp_dir().join(format!("localixd-access-{}", std::process::id()));
        std::fs::create_dir_all(&home).unwrap();
        let toml = "[devices.local]\nprofile = \"chat\"\nfolders = [\"~/code\", \"~\"]\n";
        std::fs::write(home.join("access.toml"), toml).unwrap();
        // A home that does not exist, as this system writes one, named by each of its variables.
        let person = if cfg!(windows) {
            r"C:\nonexistent\person"
        } else {
            "/nonexistent/person"
        };
        let env: BTreeMap<String, String> = (Native::home_variables().iter())
            .map(|name| ((*name).to_owned(), person.to_owned()))
            .collect();
        let grant = AccessFile::read(&home, &env).unwrap().local();
        std::fs::remove_dir_all(&home).unwrap();
        let folders = grant.folders.unwrap();
        let code = paths().normal(&format!("{person}/code")).unwrap();
        assert_eq!(folders, [code.as_str(), person]);
    }

    #[test]
    fn this_machines_browser_is_let_in_to_its_chats_folder_under_the_persons_home() {
        let home = std::env::temp_dir().join(format!("localixd-browser-{}", std::process::id()));
        std::fs::create_dir_all(&home).unwrap();
        let env = BTreeMap::from([("HOME".to_owned(), "/nonexistent/person".to_owned())]);
        let file = AccessFile::read(&home, &env).unwrap();
        std::fs::remove_dir_all(&home).unwrap();
        assert_eq!(file.browser_chats(), "/nonexistent/person/.localix/chrome");
        let grants = file.grants();
        let ids: Vec<&str> = grants.iter().map(|grant| grant.device.as_str()).collect();
        assert_eq!(ids, ["local", "browser"]);
        assert_eq!(
            file.grant(&DeviceId::browser()),
            Some(DeviceGrant::browser(
                "/nonexistent/person/.localix/chrome".to_owned()
            ))
        );
    }
}
