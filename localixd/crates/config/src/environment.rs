//! What every harness gets from the daemon's environment: the base set the composition root gives
//! (what a program needs to run as the person, find their home and reach the network through
//! their proxy, named as this system names them: R6, `localixd-os`'s `Places`). Anything else
//! passes only when the harness's definition names it in `passEnv`, so a harness someone added
//! does not see another vendor's keys.

use std::collections::BTreeMap;

use localixd_harness::definition::EnvPattern;

fn matches(pattern: &str, name: &str) -> bool {
    pattern
        .strip_suffix('*')
        .map_or(pattern == name, |prefix| name.starts_with(prefix))
}

/// The variables of `source` a harness is given: those `base` names (a trailing `*` is a
/// prefix), and those `pass_env` names.
#[must_use]
pub fn harness_environment(
    source: &BTreeMap<String, String>,
    base: &[&str],
    pass_env: &[EnvPattern],
) -> BTreeMap<String, String> {
    let passes = |name: &str| {
        base.iter().any(|pattern| matches(pattern, name))
            || pass_env
                .iter()
                .any(|pattern| matches(pattern.as_str(), name))
    };
    source
        .iter()
        .filter(|(name, _)| passes(name))
        .map(|(name, value)| (name.clone(), value.clone()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A base set as a Unix daemon gives it, in part.
    const BASE: [&str; 5] = ["PATH", "LC_*", "BROWSER", "XDG_*", "https_proxy"];

    fn env(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs
            .iter()
            .map(|(name, value)| ((*name).to_owned(), (*value).to_owned()))
            .collect()
    }

    #[test]
    fn passes_the_base_environment_by_pattern() {
        let source = env(&[
            ("XDG_CONFIG_HOME", "x"),
            ("SECRET", "s"),
            ("https_proxy", "p"),
        ]);
        assert_eq!(
            harness_environment(&source, &BASE, &[]),
            env(&[("XDG_CONFIG_HOME", "x"), ("https_proxy", "p")])
        );
    }

    #[test]
    fn passes_only_the_base_set_it_is_given() {
        let source = env(&[
            ("PATH", "/bin"),
            ("HOME", "/home/me"),
            ("SHELL", "/bin/zsh"),
        ]);
        assert_eq!(
            harness_environment(&source, &["PATH"], &[]),
            env(&[("PATH", "/bin")])
        );
        assert_eq!(harness_environment(&source, &[], &[]), BTreeMap::new());
    }

    #[test]
    fn passes_the_browser_the_person_chose() {
        // A harness that signs in through a browser opens the one `BROWSER` names, where no
        // desktop says which (a server, a phone's): without it the sign-in waits for nothing.
        let source = env(&[("BROWSER", "/usr/local/bin/xdg-open")]);
        assert_eq!(harness_environment(&source, &BASE, &[]), source);
    }

    #[test]
    fn passes_what_the_definition_names_and_nothing_of_another_vendor() {
        let source = env(&[("MY_AGENT_KEY", "a"), ("OTHER_KEY", "o"), ("LC_ALL", "C")]);
        let named = [EnvPattern::try_from("MY_AGENT_*").unwrap()];
        assert_eq!(
            harness_environment(&source, &BASE, &named),
            env(&[("MY_AGENT_KEY", "a"), ("LC_ALL", "C")])
        );
    }
}
