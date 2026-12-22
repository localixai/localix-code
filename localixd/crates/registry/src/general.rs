//! Programs that run what their arguments name, and variables that make a program load code, both
//! data (`data/general.json`, AGENTS.md D1): interpreters and shells, package managers and
//! runners, launchers. A registry entry gives a found command its arguments and environment, and
//! the daemon starts what it finds, so such a program is never taken as an agent and such a
//! variable is never passed to one found here (S3). The list names the common ones and cannot be
//! complete, so where a system has folders only it writes to, whatever is in them is no agent
//! either: nobody installs one there. What a person adds themselves is theirs to choose, and is
//! not held to it.

use std::collections::{BTreeMap, BTreeSet};

use serde::Deserialize;

use crate::entry::{Env, Platform};
use crate::look::{Look, Pending};
use crate::path::{basename, inside};
use crate::path_index::{PathCommand, command_name};

/// The list as built in.
const BUILT_IN: &str = include_str!("../data/general.json");

/// The general programs and the variables that load code.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct General {
    /// Their names, in lower case and without a version.
    programs: BTreeSet<String>,
    /// What a build of one adds to its name after the version (`python3.12-intel64`,
    /// `par5.34.pl`).
    builds: Vec<String>,
    /// What a compiler's name starts with when it is named by what it builds for
    /// (`x86_64-linux-gnu-gcc-13`).
    targets: Vec<String>,
    /// The folders only the system writes to, in lower case and less a drive, by the system's name
    /// in a [`Platform`]'s. Linux has none: its package manager puts a person's programs beside
    /// its own.
    folders: BTreeMap<String, Vec<String>>,
    /// The variables: a name, or a start of names before `*`.
    environment: Vec<String>,
}

impl General {
    /// The built-in list (its test keeps it whole).
    pub(crate) fn built_in() -> Self {
        serde_json::from_str(BUILT_IN).unwrap_or_default()
    }

    /// Whether `name` is a general program's, in any case, with any trailing version
    /// (`python3.12`, `perl5.34`, `node@22`) and with what it builds for before it.
    fn names(&self, name: &str) -> bool {
        let lower = name.to_lowercase();
        let named = (self.targets.iter())
            .find_map(|target| lower.strip_prefix(target.as_str()))
            .unwrap_or(&lower);
        let plain = (self.builds.iter())
            .find_map(|build| named.strip_suffix(build.as_str()))
            .unwrap_or(named);
        self.programs.contains(plain) || self.programs.contains(unversioned(plain))
    }

    /// Whether `path` is in a folder only the system of `platform` writes to, its letters in any
    /// case, as those systems compare them.
    fn of_the_system(&self, path: &str, platform: Option<Platform>) -> bool {
        let system = platform.and_then(|platform| platform.as_str().split('-').next());
        let Some(folders) = system.and_then(|system| self.folders.get(system)) else {
            return false;
        };
        let lower = path.to_lowercase();
        let rest = match lower.split_once(":/") {
            Some((drive, _)) if drive.len() == 1 => lower.get(2..).unwrap_or(&lower),
            _ => &lower,
        };
        folders.iter().any(|folder| inside(rest, folder))
    }

    /// Whether `command` is a general program: by its own name, by the name of the file it leads
    /// to, or by the `package` it was found as; or a program of the system itself, by the folder
    /// of either. A program's extension (`programs`) is no part of a name.
    ///
    /// # Errors
    /// [`Pending`] while where it leads is not answered yet.
    pub(crate) fn is(
        &self,
        (command, package): (&PathCommand, Option<&str>),
        (platform, programs): (Option<Platform>, &[String]),
        look: &mut Look<'_>,
    ) -> Result<bool, Pending> {
        if self.names(&command.name)
            || package.is_some_and(|package| self.names(package))
            || self.of_the_system(&command.path, platform)
        {
            return Ok(true);
        }
        let real = look.real(&command.path)?.unwrap_or(&command.path);
        let file = basename(real);
        Ok(self.names(command_name(file, programs).unwrap_or(file))
            || self.of_the_system(real, platform))
    }

    /// `env` without the variables that make a program load code, their names in any case.
    pub(crate) fn passed(&self, env: &Env) -> Env {
        let loads = |name: &str| {
            let name = name.to_uppercase();
            self.environment
                .iter()
                .any(|listed| match listed.strip_suffix('*') {
                    Some(start) => name.starts_with(start),
                    None => name == *listed,
                })
        };
        env.iter()
            .filter(|(name, _)| !loads(name))
            .map(|(name, value)| (name.clone(), value.clone()))
            .collect()
    }
}

/// `name` less a trailing version: digits, dots and what joins them to the name, and the one
/// letter a version may end in (`python3.13t`).
fn unversioned(name: &str) -> &str {
    let versioned = name
        .strip_suffix(|c: char| c.is_ascii_lowercase())
        .filter(|rest| rest.ends_with(|c: char| c.is_ascii_digit()))
        .unwrap_or(name);
    if !versioned.ends_with(|c: char| c.is_ascii_digit()) {
        return name;
    }
    versioned.trim_end_matches(|c: char| c.is_ascii_digit() || matches!(c, '.' | '-' | '_' | '@'))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "test code")]
mod tests {
    use super::{BUILT_IN, General, unversioned};
    use crate::entry::Env;

    #[test]
    fn the_built_in_list_reads_whole_and_is_written_as_it_is_compared() {
        let list: General = serde_json::from_str(BUILT_IN).unwrap();
        assert!(!list.programs.is_empty() && !list.environment.is_empty());
        for name in &list.programs {
            assert!(list.names(name), "{name}");
            assert_eq!(*name, name.to_lowercase());
        }
        for target in &list.targets {
            assert!(target.ends_with('-') && *target == target.to_lowercase());
        }
        for name in &list.environment {
            assert_eq!(*name, name.to_uppercase());
        }
        let systems: Vec<&str> = list.folders.keys().map(String::as_str).collect();
        assert_eq!(systems, ["darwin", "windows"]);
        for folder in list.folders.values().flatten() {
            assert!(folder.starts_with('/'), "{folder}");
            assert_eq!(*folder, folder.to_lowercase());
        }
    }

    #[test]
    fn a_trailing_version_is_no_part_of_a_name() {
        for (name, plain) in [
            ("python3.12", "python"),
            ("python3.13t", "python"),
            ("node@22", "node"),
            ("luajit-2.1.0", "luajit"),
            ("env0-agent", "env0-agent"),
            ("agent", "agent"),
            ("run-parts", "run-parts"),
        ] {
            assert_eq!(unversioned(name), plain);
        }
    }

    #[test]
    fn variables_that_load_code_are_dropped_in_any_case_and_by_their_start() {
        let env: Env = [
            "Path",
            "NODE_OPTIONS",
            "GIT_SSH_COMMAND",
            "npm_config_registry",
        ]
        .into_iter()
        .chain(["GITHUB_HOST", "EXAMPLE_NODE_OPTIONS"])
        .map(|name| (name.to_owned(), "x".to_owned()))
        .collect();
        let passed = General::built_in().passed(&env);
        let names: Vec<&str> = passed.keys().map(String::as_str).collect();
        assert_eq!(names, ["EXAMPLE_NODE_OPTIONS", "GITHUB_HOST"]);
    }
}
