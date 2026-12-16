//! How a terminal sign-in method signs in, as the harness's definition declares it (`signIn`,
//! D1): the way the method as the harness gave it ends (its `flow`), and variants, each a
//! literal change to its program (arguments after its own, variables over its own) that signs
//! in another way. A definition may also declare a terminal method the harness does not list:
//! the harness's own interactive command (its `terminal`) with the declared arguments. Clients
//! are told the flows alone (`HarnessAuthMethod.flow`, `flows`), never an argv or a variable
//! (S3), and ask for one by its name (`terminals/open`'s `flow`).
//!
//! Which flow runs when a client names none ([`SignInMethod::chosen`]): a client on this machine
//! (the `local` device) gets `browser`, whose sign-in ends on this machine's loopback where its
//! browser is; a client on any other device (over the relay link or not) gets `device`, else
//! `paste`, which finish on whatever device the person holds; either gets the method as given
//! when nothing it prefers is declared.

use std::collections::BTreeMap;

use localixd_contracts::ext::sign_in::{AuthFlow, AuthMethodKind, HarnessAuthMethod};

use super::{SignInMethod, SignInRun};
use crate::harnesses::HarnessEntry;

/// A definition's rule for one terminal sign-in method; the shell leaves out each variant whose
/// least version the machine's command does not meet, or meets unknown.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SignInRule {
    /// The method's id, as the harness lists it or as this declares it.
    pub method: String,
    /// A terminal method the harness does not list, which this declares.
    pub declared: Option<Declared>,
    /// How the method as given signs in, when known.
    pub flow: Option<AuthFlow>,
    /// The other ways it signs in.
    pub variants: Vec<FlowChange>,
}

/// A declared terminal method: the harness's interactive command with these arguments.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Declared {
    /// Its name, to show.
    pub name: String,
    /// The arguments after the harness's interactive command.
    pub args: Vec<String>,
}

/// A variant: what changes in the method's program for it to sign in by `flow`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FlowChange {
    /// How it signs in.
    pub flow: AuthFlow,
    /// The arguments after the method's own.
    pub args: Vec<String>,
    /// The variables set over the method's.
    pub env: BTreeMap<String, String>,
}

/// A variant as the daemon runs it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SignInVariant {
    /// How it signs in.
    pub flow: AuthFlow,
    /// What runs for it.
    pub run: SignInRun,
}

/// The flows a client on another device prefers, in order.
const AWAY: [AuthFlow; 2] = [AuthFlow::Device, AuthFlow::Paste];
/// The flows a client on this machine prefers.
const HERE: [AuthFlow; 1] = [AuthFlow::Browser];

impl SignInMethod {
    /// What runs for a client that asked for `asked`, or on this machine (`here`) when it asked
    /// none, and the flow it signs in by when known.
    ///
    /// # Errors
    /// Why it cannot run: not a terminal method, or a flow it does not declare.
    pub fn chosen(
        &self,
        asked: Option<AuthFlow>,
        here: bool,
    ) -> Result<(&SignInRun, Option<AuthFlow>), &'static str> {
        let given = self.run.as_ref().ok_or("not a terminal sign-in method")?;
        let by = |flow: AuthFlow| {
            if self.flow == Some(flow) {
                return Some((given, Some(flow)));
            }
            (self.variants.iter())
                .find(|variant| variant.flow == flow)
                .map(|variant| (&variant.run, Some(flow)))
        };
        if let Some(asked) = asked {
            return by(asked).ok_or("the method does not sign in by that flow");
        }
        let preferred: &[AuthFlow] = if here { &HERE } else { &AWAY };
        Ok((preferred.iter().find_map(|flow| by(*flow))).unwrap_or((given, self.flow)))
    }
}

/// `methods` with `entry`'s rules: each terminal method a rule names given its flow and
/// variants, and each declared method the harness does not list added, when the harness has an
/// interactive command to run it by.
pub(super) fn ruled(methods: &mut Vec<SignInMethod>, entry: Option<&HarnessEntry>) {
    let Some(entry) = entry else { return };
    for rule in &entry.checked.sign_in {
        let listed = methods
            .iter()
            .position(|method| method.told.id == rule.method);
        let at = match (listed, &rule.declared) {
            (Some(at), _) => at,
            (None, Some(declared)) => match self::declared(entry, &rule.method, declared) {
                Some(method) => {
                    methods.push(method);
                    methods.len() - 1
                }
                None => continue,
            },
            (None, None) => continue,
        };
        if let Some(method) = methods.get_mut(at) {
            flowed(method, rule);
        }
    }
}

/// A declared method as the daemon keeps it: the harness's interactive command with the
/// declared arguments, and the variables its definition sets; none without such a command.
fn declared(entry: &HarnessEntry, id: &str, declared: &Declared) -> Option<SignInMethod> {
    let command = entry
        .checked
        .terminal
        .as_ref()
        .filter(|argv| !argv.is_empty())?;
    entry.launch.as_ref()?;
    Some(SignInMethod {
        told: HarnessAuthMethod {
            id: id.to_owned(),
            name: declared.name.clone(),
            description: None,
            kind: AuthMethodKind::Terminal.into(),
            flow: None,
            flows: None,
        },
        run: Some(SignInRun {
            argv: command.iter().chain(&declared.args).cloned().collect(),
            env: entry.checked.set_env.clone(),
        }),
        flow: None,
        variants: Vec::new(),
    })
}

/// `method`, a terminal one, given `rule`'s flow and variants, and clients told the flows.
fn flowed(method: &mut SignInMethod, rule: &SignInRule) {
    let Some(given) = method.run.clone() else {
        return;
    };
    method.flow = rule.flow;
    method.variants = (rule.variants.iter())
        .filter(|change| Some(change.flow) != rule.flow)
        .map(|change| {
            let mut run = given.clone();
            run.argv.extend(change.args.iter().cloned());
            run.env.extend(change.env.clone());
            SignInVariant {
                flow: change.flow,
                run,
            }
        })
        .collect();
    let flows: Vec<AuthFlow> = (rule.flow.into_iter())
        .chain(method.variants.iter().map(|variant| variant.flow))
        .collect();
    method.told.flow = rule.flow.map(Into::into);
    method.told.flows = (!flows.is_empty()).then(|| flows.into_iter().map(Into::into).collect());
}

#[cfg(test)]
#[allow(
    clippy::unwrap_used,
    reason = "test code: a broken fixture is the test's failure"
)]
mod tests {
    use super::*;

    fn run(args: &[&str]) -> SignInRun {
        SignInRun {
            argv: args.iter().map(|arg| (*arg).to_owned()).collect(),
            env: BTreeMap::new(),
        }
    }

    fn method(flow: Option<AuthFlow>, variants: &[(AuthFlow, &str)]) -> SignInMethod {
        SignInMethod {
            told: HarnessAuthMethod {
                id: "login".to_owned(),
                name: "Log in".to_owned(),
                description: None,
                kind: AuthMethodKind::Terminal.into(),
                flow: None,
                flows: None,
            },
            run: Some(run(&["agent", "login"])),
            flow,
            variants: (variants.iter())
                .map(|(flow, arg)| SignInVariant {
                    flow: *flow,
                    run: run(&["agent", "login", arg]),
                })
                .collect(),
        }
    }

    fn argv(chosen: (&SignInRun, Option<AuthFlow>)) -> (String, Option<AuthFlow>) {
        (chosen.0.argv.join(" "), chosen.1)
    }

    #[test]
    fn a_client_here_gets_the_browser_and_one_away_a_code() {
        let both = method(Some(AuthFlow::Browser), &[(AuthFlow::Device, "--device")]);
        let here = argv(both.chosen(None, true).unwrap());
        assert_eq!(here, ("agent login".to_owned(), Some(AuthFlow::Browser)));
        let away = argv(both.chosen(None, false).unwrap());
        let device = ("agent login --device".to_owned(), Some(AuthFlow::Device));
        assert_eq!(away, device);
        // Paste when no device code is declared; the method as given when neither is.
        let paste = method(None, &[(AuthFlow::Paste, "--paste")]);
        let away = argv(paste.chosen(None, false).unwrap());
        assert_eq!(
            away,
            ("agent login --paste".to_owned(), Some(AuthFlow::Paste))
        );
        let here = argv(paste.chosen(None, true).unwrap());
        assert_eq!(here, ("agent login".to_owned(), None));
        let plain = method(None, &[]);
        assert_eq!(argv(plain.chosen(None, false).unwrap()).1, None);
    }

    #[test]
    fn a_flow_asked_for_is_one_the_method_declares() {
        let both = method(Some(AuthFlow::Browser), &[(AuthFlow::Device, "--device")]);
        let asked = argv(both.chosen(Some(AuthFlow::Browser), false).unwrap());
        assert_eq!(asked, ("agent login".to_owned(), Some(AuthFlow::Browser)));
        let asked = argv(both.chosen(Some(AuthFlow::Device), true).unwrap());
        assert_eq!(asked.1, Some(AuthFlow::Device));
        assert!(both.chosen(Some(AuthFlow::Key), false).is_err());
        let mut agent = method(None, &[]);
        agent.run = None;
        assert!(agent.chosen(None, true).is_err());
    }
}
