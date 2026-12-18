//! A harness definition's `unguardedModes`, `subagents` and `turns` made into the core's own
//! [`Rules`], and its `signIn` into the core's [`SignInRule`]s (R2: the core names no crate but
//! `contracts`, so it cannot take `localixd-harness`'s rules as they are): the same values and
//! paths, as plain text.

use localixd_config::resolve::ResolvedHarness;
use localixd_core::harnesses::{Declared, FlowChange, SignInRule};
use localixd_core::index::{Mark, TurnMarks};
use localixd_core::sessions::{Match, Rules, Subagents};
use localixd_harness::definition::Arg;
use localixd_harness::rules::{self, Bounded, PathPart, SubagentRules};
use localixd_harness::turns;

/// The core's [`Rules`] for one resolved harness; none when its definition says neither.
#[must_use]
pub fn rules(harness: &ResolvedHarness) -> Option<Rules> {
    let unguarded = harness
        .unguarded_modes
        .iter()
        .flatten()
        .map(|mode| mode.as_str().to_owned())
        .collect();
    let made = Rules {
        unguarded,
        subagents: harness.subagents.as_ref().map(subagents),
        turns: harness.turns.as_ref().map(turn_marks),
    };
    (made != Rules::default()).then_some(made)
}

/// The core's [`Subagents`] for a definition's `subagents`.
fn subagents(rules: &SubagentRules) -> Subagents {
    Subagents {
        parent: keys(rules.parent.items()),
        launch: matching(&rules.launch.field, &rules.launch.is),
        name: rules.launch.name.as_ref().map(|path| keys(path.items())),
        report: rules.report.as_ref().map(|report| {
            (
                matching(&report.field, &report.is),
                keys(report.text.items()),
            )
        }),
        background: rules
            .background
            .as_ref()
            .map(|background| matching(&background.field, &background.is)),
    }
}

/// The core's [`TurnMarks`] for a definition's `turns`.
#[must_use]
pub fn turn_marks(marks: &turns::TurnMarks) -> TurnMarks {
    let mark = |all: &[rules::Match],
                not: Option<&Bounded<rules::Match, 1, 6>>,
                turn: Option<&rules::FieldPath>| Mark {
        all: all.iter().map(|it| matching(&it.field, &it.is)).collect(),
        not: not.map_or_else(Vec::new, |not| {
            not.items()
                .iter()
                .map(|it| matching(&it.field, &it.is))
                .collect()
        }),
        turn: turn.map(|path| keys(path.items())),
    };
    TurnMarks {
        began: (marks.began.items().iter())
            .map(|began| mark(began.all.items(), began.not.as_ref(), began.turn.as_ref()))
            .collect(),
        ended: (marks.ended.items().iter())
            .map(|ended| {
                (
                    mark(ended.all.items(), ended.not.as_ref(), ended.turn.as_ref()),
                    ended.stop,
                )
            })
            .collect(),
        activity: marks.activity.as_ref().map(|path| keys(path.items())),
    }
}

/// The core's sign-in rules for one resolved harness: its `signIn`, each variant its command's
/// version does not meet already left out by resolving.
#[must_use]
pub fn sign_in(harness: &ResolvedHarness) -> Vec<SignInRule> {
    let texts = |args: Option<&Bounded<Arg, 1, 16>>| -> Vec<String> {
        (args.into_iter().flat_map(Bounded::items))
            .map(|arg| arg.as_str().to_owned())
            .collect()
    };
    (harness.sign_in.iter().flatten())
        .map(|rule| SignInRule {
            method: rule.method.as_str().to_owned(),
            declared: (rule.name.as_ref()).map(|name| Declared {
                name: name.as_str().to_owned(),
                args: texts(rule.args.as_ref()),
            }),
            flow: rule.flow,
            variants: (rule.variants.iter().flat_map(Bounded::items))
                .map(|variant| FlowChange {
                    flow: variant.flow,
                    args: texts(variant.args.as_ref()),
                    env: (variant.env.iter().flatten())
                        .map(|(name, value)| (name.as_str().to_owned(), value.clone()))
                        .collect(),
                })
                .collect(),
        })
        .collect()
}

/// A field and the values that match it, as plain text.
fn matching(field: &rules::FieldPath, is: &Bounded<rules::MatchValue, 1, 16>) -> Match {
    Match {
        field: keys(field.items()),
        is: is
            .items()
            .iter()
            .map(|value| value.as_str().to_owned())
            .collect(),
    }
}

/// A path's keys as plain text.
fn keys(path: &[PathPart]) -> Vec<String> {
    path.iter().map(|key| key.as_str().to_owned()).collect()
}

#[cfg(test)]
mod tests {
    //! The rules as a definition writes them, made into the core's.

    use super::*;
    use serde_json::json;

    #[test]
    fn subagent_rules_keep_their_paths_and_values() {
        let rules: SubagentRules = serde_json::from_value(json!({
            "parent": ["_meta", "vendor", "parent"],
            "launch": { "field": ["rawInput", "tool"], "is": ["spawn"], "name": ["rawInput", "agent"] },
            "report": { "field": ["rawInput", "tool"], "is": ["report"], "text": ["rawInput", "text"] },
        }))
        .unwrap();
        let made = subagents(&rules);
        assert_eq!(made.parent, ["_meta", "vendor", "parent"]);
        assert_eq!(made.launch.is, ["spawn"]);
        assert_eq!(made.name.unwrap(), ["rawInput", "agent"]);
        assert_eq!(made.report.unwrap().1, ["rawInput", "text"]);
        assert_eq!(made.background, None);
    }
}
