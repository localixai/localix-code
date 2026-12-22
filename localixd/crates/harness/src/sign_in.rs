//! How a harness's terminal sign-in methods sign in, as data in its definition (`signIn`, D1):
//! per method, the way it ends as the harness gives it (`flow`) and variants, each a literal
//! change to its program (arguments after its own, variables over its own) that signs in another
//! way, with the least version of the harness's command known to take it. A rule may also declare
//! a terminal method the harness does not list (`name`): the harness's own interactive command
//! (`terminal`) with `args`. Clients are told the flows alone and choose one by name; nothing a
//! client sends becomes an argument or a variable (S3).

use std::collections::BTreeMap;

use localixd_contracts::ext::sign_in::AuthFlow;
use serde::{Deserialize, Serialize};

use crate::checked_text;
use crate::definition::{Arg, EnvName, Name, Version};
use crate::rules::Bounded;
use crate::text::{TextError, present, within};

checked_text!(
    /// A sign-in method's id: 1 to 200 characters.
    MethodId,
    "a method id of 1 to 200 characters",
    |text| within(text, 1, 200)
);

/// One variant of a method: what changes in its program for it to sign in by `flow`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SignInVariant {
    /// How it signs in.
    pub flow: AuthFlow,
    /// The arguments after the method's own: 1 to 16.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub args: Option<Bounded<Arg, 1, 16>>,
    /// The variables set over the method's.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub env: Option<BTreeMap<EnvName, String>>,
    /// The least version of the harness's command (its `requires`' version found) known to
    /// take it; absent, any. With it, a version found lower or none found leaves the variant
    /// out, and the method runs as given.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub since: Option<Version>,
}

impl SignInVariant {
    /// Whether it is offered where the harness's command is at `found`.
    #[must_use]
    pub fn offered(&self, found: Option<&Version>) -> bool {
        let Some(since) = &self.since else {
            return true;
        };
        let parts = |version: &Version| -> Vec<u64> {
            (version.as_str().split('.'))
                .map(|part| part.parse().unwrap_or(u64::MAX))
                .collect()
        };
        found.is_some_and(|found| parts(found) >= parts(since))
    }
}

impl SignInRule {
    /// The rule where the harness's command is at `found`: the variants not offered there left
    /// out (`SignInVariant::offered`).
    #[must_use]
    pub fn at(&self, found: Option<&Version>) -> Self {
        let kept: Vec<SignInVariant> = (self.variants.iter().flat_map(Bounded::items))
            .filter(|variant| variant.offered(found))
            .cloned()
            .collect();
        Self {
            variants: Bounded::try_from(kept).ok(),
            ..self.clone()
        }
    }
}

/// A rule as written: checked whole into a [`SignInRule`].
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Written {
    method: MethodId,
    #[serde(default, deserialize_with = "present")]
    name: Option<Name>,
    #[serde(default, deserialize_with = "present")]
    args: Option<Bounded<Arg, 1, 16>>,
    #[serde(default, deserialize_with = "present")]
    flow: Option<AuthFlow>,
    #[serde(default, deserialize_with = "present")]
    variants: Option<Bounded<SignInVariant, 1, 4>>,
}

/// The rule of one terminal sign-in method: each flow named once, among `flow` and the
/// variants', and `args` only with `name`, for a method the rule declares.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(try_from = "Written")]
pub struct SignInRule {
    /// The method's id, as the harness lists it or as this declares it.
    pub method: MethodId,
    /// A terminal method the harness does not list, by this name: its interactive command with
    /// `args` signs it in.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<Name>,
    /// The declared method's arguments after the interactive command.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub args: Option<Bounded<Arg, 1, 16>>,
    /// How the method as given signs in, when known.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub flow: Option<AuthFlow>,
    /// Its variants: 1 to 4.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub variants: Option<Bounded<SignInVariant, 1, 4>>,
}

impl TryFrom<Written> for SignInRule {
    type Error = TextError;

    fn try_from(written: Written) -> Result<Self, Self::Error> {
        let Written {
            method,
            name,
            args,
            flow,
            variants,
        } = written;
        if args.is_some() && name.is_none() {
            return Err(TextError {
                what: "args only for a method the rule declares, with its name",
                value: method.as_str().to_owned(),
            });
        }
        let mut flows: Vec<AuthFlow> = flow.into_iter().collect();
        for variant in variants.iter().flat_map(Bounded::items) {
            if flows.contains(&variant.flow) {
                return Err(TextError {
                    what: "each flow of a method named once",
                    value: method.as_str().to_owned(),
                });
            }
            flows.push(variant.flow);
        }
        Ok(Self {
            method,
            name,
            args,
            flow,
            variants,
        })
    }
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use serde_json::json;

    use super::*;

    fn rule(value: serde_json::Value) -> Result<SignInRule, serde_json::Error> {
        serde_json::from_value(value)
    }

    #[test]
    fn a_rule_names_each_flow_once_and_declares_args_with_a_name() {
        let both = json!({
            "method": "login", "flow": "browser",
            "variants": [{ "flow": "device", "args": ["--device-code"] }],
        });
        assert!(rule(both).is_ok());
        let twice =
            json!({ "method": "login", "flow": "device", "variants": [{ "flow": "device" }] });
        assert!(rule(twice).is_err());
        let unnamed = json!({ "method": "login", "args": ["login"] });
        assert!(rule(unnamed).is_err());
        let declared = json!({ "method": "login", "name": "Log in", "args": ["login"] });
        assert!(rule(declared).is_ok());
        let unknown = json!({ "method": "login", "argv": ["x"] });
        assert!(rule(unknown).is_err());
        let flow = json!({ "method": "login", "flow": "sms" });
        assert!(rule(flow).is_err());
    }

    /// It is kept in the installed harnesses' file: the keys and their order stay.
    #[test]
    fn what_was_read_is_written_back() {
        for text in [
            r#"{"method":"login","name":"Log in","args":["login"],"flow":"browser","variants":[{"flow":"device","args":["--device-code"],"env":{"CODE":"1"},"since":"1.2.0"}]}"#,
            r#"{"method":"login"}"#,
        ] {
            let read: SignInRule = serde_json::from_str(text).unwrap();
            assert_eq!(serde_json::to_string(&read).unwrap(), text);
        }
    }

    #[test]
    fn a_variant_with_a_least_version_needs_one_found_at_it() {
        let variant = |since: Option<&str>| SignInVariant {
            flow: AuthFlow::Device,
            args: None,
            env: None,
            since: since.map(|since| Version::try_from(since).unwrap()),
        };
        let found = |text: &str| Version::try_from(text).unwrap();
        assert!(variant(None).offered(None));
        assert!(variant(Some("1.2.0")).offered(Some(&found("1.10.0"))));
        assert!(variant(Some("1.2.0")).offered(Some(&found("1.2.0"))));
        assert!(!variant(Some("1.2.0")).offered(Some(&found("1.1.9"))));
        assert!(!variant(Some("1.2.0")).offered(None), "an unknown version");
        let rule = SignInRule {
            method: MethodId::try_from("login").unwrap(),
            name: None,
            args: None,
            flow: Some(AuthFlow::Browser),
            variants: Bounded::try_from(vec![variant(None), variant(Some("2.0.0"))]).ok(),
        };
        let kept = |at: Option<&str>| {
            let at = at.map(found);
            rule.at(at.as_ref())
                .variants
                .map_or(0, |list| list.items().len())
        };
        assert_eq!(kept(Some("2.1.0")), 2);
        assert_eq!(kept(None), 1);
    }
}
