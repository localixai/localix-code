//! A resolved harness as the core keeps it: what clients are told of it, how it is started, and
//! what decided its state.

use localixd_config::resolve::{HarnessState, ResolvedHarness};
use localixd_contracts::ext::harnesses::HarnessSummary;
use localixd_core::{HarnessEntry, Launch};

use super::named;

/// A resolved harness as the core keeps it: what clients are told, and how to start it when it
/// can run.
pub(crate) fn entry(resolved: &ResolvedHarness) -> HarnessEntry {
    let launch = match resolved.state {
        HarnessState::Ready | HarnessState::Outdated { .. } => Some(Launch {
            argv: resolved
                .argv
                .args()
                .iter()
                .map(|arg| arg.as_str().to_owned())
                .collect(),
            env: resolved.env.clone(),
        }),
        HarnessState::Missing { .. } | HarnessState::Unsupported { .. } => None,
    };
    let summary = HarnessSummary {
        id: resolved.info.id.clone(),
        name: resolved.info.name.as_str().to_owned(),
        description: resolved
            .info
            .description
            .as_ref()
            .map(|text| text.as_str().to_owned()),
        icon: resolved
            .info
            .icon
            .as_ref()
            .map(|icon| icon.as_str().to_owned()),
        state: resolved.state.kind().into(),
        source: resolved.source.map(Into::into),
    };
    HarnessEntry {
        summary,
        launch,
        sessions_dir: resolved.sessions_dir.clone(),
        checked: checked(resolved),
    }
}

/// What decided the harness's state, and whether `harnesses/remove` takes it away, as
/// `_ai.localix/harnesses/list` tells it.
fn checked(resolved: &ResolvedHarness) -> localixd_core::Checked {
    let removable = resolved.removable;
    // Its own interactive command, which a terminal of it runs (`_ai.localix/terminals/open`).
    let terminal = (resolved.terminal.as_ref()).map(|argv| {
        argv.args()
            .iter()
            .map(|arg| arg.as_str().to_owned())
            .collect()
    });
    let sign_in = crate::rules::sign_in(resolved);
    let build = resolved.build.clone();
    let Some(checked) = &resolved.checked else {
        return localixd_core::Checked {
            removable,
            set_env: resolved.set_env.clone(),
            terminal,
            build,
            sign_in,
            ..localixd_core::Checked::default()
        };
    };
    localixd_core::Checked {
        command: Some(checked.command.clone()),
        name: Some(named::command_name(&checked.command)),
        found: checked.found.clone().map(String::from),
        tested: checked.tested.clone().map(String::from),
        install: checked.install.clone().map(String::from),
        upgrade: checked.upgrade.clone().map(String::from),
        url: checked.url.clone().map(String::from),
        removable,
        set_env: resolved.set_env.clone(),
        terminal,
        build,
        sign_in,
    }
}
