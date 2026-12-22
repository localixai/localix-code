//! A patch whose caller goes away, or whose computer gives up waiting for its own disk.

use std::time::Duration;

use super::{A, MOVE_ONTO_DELETED, SEVERAL, SWAP, apply, before, on, patched, patches};
use crate::patches::Patches;
use crate::rig::{Fate, Machine};

const READ: &str = "_ai.localix/files/read";
const DOUBT: &str = "` was changed is not known.";

#[tokio::test]
async fn a_patch_whose_caller_goes_away_at_any_step_is_made_whole() {
    for (patch, _, after) in patches() {
        for step in 0..16 {
            let mut changes = 0;
            let (saw, mut there) = tokio::sync::mpsc::channel(1);
            let judge = move |_: usize, method: &str, _: &str| {
                changes += usize::from(method != READ);
                if changes == step + 1 {
                    let _full = saw.try_send(());
                }
                Fate::Done
            };
            let machine = Machine::unix(&before(), Box::new(judge));
            let (target, serving) = machine.serve("linux", "/home/a", "/w").await;
            let patches = Patches::default();
            let text = format!("*** Begin Patch\n{patch}*** End Patch\n");
            tokio::select! {
                biased;
                _ = there.recv() => {}
                done = apply(&target, &patches, &text) => assert!(done.is_ok()),
            }
            patches.ended().await;
            drop(target);
            let files = serving.await.unwrap().files;
            let left: Vec<(&str, &str)> = files.iter().map(|(at, text)| (&**at, &**text)).collect();
            assert_eq!(left, after, "dropped at change {step} of\n{patch}");
        }
    }
}

/// `fate` for the first call of `method` about `path`.
fn once(
    fate: Fate,
    method: &'static str,
    path: &'static str,
) -> impl FnMut(usize, &str, &str) -> Fate + Send + 'static {
    let mut met = false;
    move |_, asked, about| {
        if !met && asked == method && about == path {
            met = true;
            return fate;
        }
        Fate::Done
    }
}

#[tokio::test]
async fn a_change_the_computer_gave_up_on_is_not_said_to_be_undone() {
    for (patch, method, path) in [
        (MOVE_ONTO_DELETED, "_ai.localix/files/rename", "b.txt"),
        (SWAP, "_ai.localix/files/rename", "a.txt.before-patch"),
        (SEVERAL, "_ai.localix/files/write", "a.txt"),
        (SEVERAL, "_ai.localix/files/delete", "b.txt"),
    ] {
        let judge = once(Fate::Late, method, path);
        let (said, failed, _) = patched(&before(), patch, judge).await;
        let about = path.trim_end_matches(".before-patch");
        assert!(
            failed && said.contains(&format!("Whether `{about}{DOUBT}")),
            "{said}"
        );
        assert_eq!(said.matches(DOUBT).count(), 1, "{said}");
    }
}

#[tokio::test]
async fn a_late_read_or_a_late_write_beside_a_file_casts_no_doubt_on_it() {
    // Late are the looks at `b.txt` and at the names beside it, and the writes of its new file.
    for (method, path, left) in [
        (READ, "b.txt.after-patch", false),
        (READ, "b.txt.before-patch", false),
        ("_ai.localix/files/copy", "b.txt.after-patch", true),
        ("_ai.localix/files/write", "b.txt.after-patch", true),
    ] {
        let judge = once(Fate::Late, method, path);
        let (said, failed, files) = patched(&before(), MOVE_ONTO_DELETED, judge).await;
        assert!(failed && !said.contains(DOUBT), "{method} {path}: {said}");
        assert!(said.contains("Nothing was changed before that."), "{said}");
        assert!(said.contains("Not changed:\nM b.txt"), "{said}");
        assert_eq!(files["/w/a.txt"], A);
        assert_eq!(files.contains_key("/w/b.txt.after-patch"), left, "{said}");
        assert_eq!(said.contains("in `b.txt.after-patch`."), left, "{said}");
    }
    // Asked once more right before the two change places.
    let mut looks = 0;
    let second = move |_: usize, method: &str, path: &str| {
        let look = method == READ && path == "b.txt";
        looks += usize::from(look);
        if look && looks == 3 {
            Fate::Late
        } else {
            Fate::Done
        }
    };
    let (said, failed, files) = patched(&before(), MOVE_ONTO_DELETED, second).await;
    assert!(failed && !said.contains(DOUBT), "{said}");
    assert_eq!(files.len(), 2, "{files:?}: {said}");
}

#[tokio::test]
async fn a_name_that_may_not_be_read_is_passed_over() {
    let judge = once(Fate::Refused, READ, "b.txt.before-patch");
    let (said, failed, files) = patched(&before(), MOVE_ONTO_DELETED, judge).await;
    assert!(!failed && !said.contains("was there before"), "{said}");
    assert_eq!(files.len(), 1, "{files:?}: {said}");
}

#[tokio::test]
async fn a_file_put_back_as_the_connection_drops_is_not_said_to_be_gone() {
    // The new file is refused its place, and the way back of the old one is not answered.
    for lost in [Fate::LostBefore, Fate::LostAfter, Fate::Late] {
        let mut renames = 0;
        let judge = move |_: usize, method: &str, _: &str| {
            renames += usize::from(method == "_ai.localix/files/rename");
            match (method, renames) {
                ("_ai.localix/files/rename", 2) => Fate::Refused,
                ("_ai.localix/files/rename", 3) => lost,
                _ => Fate::Done,
            }
        };
        let (said, failed, _) = patched(&before(), MOVE_ONTO_DELETED, judge).await;
        assert!(
            failed && said.contains(&format!("Whether `b.txt{DOUBT}")),
            "{said}"
        );
        assert!(!said.contains("D b.txt"), "{said}");
        assert!(
            said.contains("may be beside it, in `b.txt.before-patch`"),
            "{said}"
        );
    }
}

#[tokio::test(start_paused = true)]
async fn a_patch_to_a_computer_already_silent_ends() {
    let machine = Machine::unix(&before(), Box::new(once(Fate::Silent, READ, "a.txt")));
    let ended = tokio::time::timeout(Duration::from_secs(600), on(machine, SEVERAL)).await;
    let (said, failed, _) = ended.expect("the patch waits for ever");
    assert!(failed && !said.contains(DOUBT), "{said}");
}

#[tokio::test(start_paused = true)]
async fn a_patch_whose_computer_falls_silent_ends_and_says_what_is_not_known() {
    let judge = once(Fate::Silent, "_ai.localix/files/write", "a.txt");
    let machine = Machine::unix(&before(), Box::new(judge));
    let ended = tokio::time::timeout(Duration::from_secs(600), on(machine, SEVERAL)).await;
    let (said, failed, _) = ended.expect("the patch waits for ever");
    assert!(
        failed && said.contains(&format!("Whether `a.txt{DOUBT}")),
        "{said}"
    );
    assert!(said.contains("Already changed:\nA 1.txt"), "{said}");
}
