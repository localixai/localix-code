//! What a warm-up ends with: the harnesses it read, for the check it is part of, only while they are
//! still true; and an adapter's npm that failed, by its own last words.

use localixd::probes::Probes;

use super::{Machine, executable};

#[tokio::test(flavor = "multi_thread")]
async fn the_harnesses_it_read_are_given_only_while_nothing_changed_since() {
    let root = tempfile::tempdir().unwrap();
    let machine = Machine::new(root.path(), "1.2.3");
    let mut probes = Probes::default();
    assert!(!machine.gives(false, &mut probes).await, "all is new");
    assert!(machine.gives(false, &mut probes).await, "nothing to do");
    assert!(
        !machine.gives(true, &mut probes).await,
        "a registry fetched"
    );
    std::fs::remove_dir_all(&machine.global).unwrap();
    assert!(
        !machine.gives(false, &mut probes).await,
        "an adapter installed"
    );
    std::fs::remove_dir_all(&machine.global).unwrap();
    executable(&machine.bin.join("npm"), "#!/bin/sh\nexit 1\n");
    assert!(
        machine.gives(false, &mut probes).await,
        "one that could not be installed changed nothing"
    );
}

/// The last three lines npm wrote, else how it ended, for each of the two folders it was asked to
/// install into; and it is given no variable of the daemon's but those it needs.
#[tokio::test(flavor = "multi_thread")]
async fn an_npm_that_fails_is_told_by_its_last_lines_or_by_how_it_ended() {
    let given = "${LOCALIXD_REGISTRY_URL-not given}";
    for (npm, why) in [
        (
            format!("#!/bin/sh\nprintf 'a\\nb\\nc\\n%s\\n' \"{given}\" >&2\nexit 1\n"),
            "b; c; not given; then b; c; not given",
        ),
        (
            "#!/bin/sh\nexit 3\n".to_owned(),
            "npm ended Exit(Code(3)); then npm ended Exit(Code(3))",
        ),
    ] {
        let root = tempfile::tempdir().unwrap();
        let machine = Machine::new(root.path(), "1.2.3");
        executable(&machine.bin.join("npm"), &npm);
        let reports = machine.warm(false, &mut Probes::default()).await;
        assert_eq!(
            reports.last(),
            Some(&format!("registry done, adapter failed: {why} | done"))
        );
    }
}
