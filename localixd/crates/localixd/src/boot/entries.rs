//! A resolved harness as the core keeps it: what clients are told of it, how it is started, and
//! what decided its state.

use localixd_config::resolve::ResolvedHarness;
use localixd_contracts::ext::harnesses::HarnessSummary;
use localixd_core::{HarnessEntry, Launch};
use localixd_harness::definition::Argv;

use super::named;

/// A resolved harness as the core keeps it: what clients are told, and how to start it when it
/// can run.
pub(crate) fn entry(resolved: &ResolvedHarness) -> HarnessEntry {
    let launch = resolved.state.runs().then(|| Launch {
        argv: resolved.argv.to_strings(),
        env: resolved.env.clone(),
    });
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
        source: Some(resolved.source.into()),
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
    let of_any = localixd_core::Checked {
        removable: resolved.removable,
        set_env: resolved.set_env.clone(),
        // Its own interactive command, which a terminal of it runs (`_ai.localix/terminals/open`).
        terminal: resolved.terminal.as_ref().map(Argv::to_strings),
        build: resolved.build.clone(),
        sign_in: crate::rules::sign_in(resolved),
        ..localixd_core::Checked::default()
    };
    let Some(checked) = &resolved.checked else {
        return of_any;
    };
    localixd_core::Checked {
        command: Some(checked.command.clone()),
        name: Some(named::command_name(&checked.command)),
        found: checked.found.clone().map(String::from),
        tested: checked.tested.clone().map(String::from),
        install: checked.install.clone().map(String::from),
        upgrade: checked.upgrade.clone().map(String::from),
        url: checked.url.clone().map(String::from),
        ..of_any
    }
}
