//! The daemon family's own pieces, apart from a core: what a restart may say.

use super::Restart;

#[test]
fn a_daemon_restarts_only_when_its_shell_says_it_can() {
    assert!(matches!(Restart::default(), Restart::Refused(reason) if reason.contains("serve")));
}
