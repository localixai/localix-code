//! A patch met by every failure at every step: the texts it keeps are always on the machine, and
//! the answer names what was changed.

mod cut;
mod props;
mod windows;

use std::collections::BTreeMap;

use localixd_mcp::ToolResult;

use super::apply;
use crate::patches::Patches;
use crate::rig::{Fate, Machine};

fn text(result: &ToolResult) -> &str {
    &result.text
}

/// Applies `patch` to a machine with `files` in `/w`, each of its changes judged by `judge`: the
/// answer, whether it is a failure, and the files left.
async fn patched(
    files: &[(&str, &str)],
    patch: &str,
    judge: impl FnMut(usize, &str, &str) -> Fate + Send + 'static,
) -> (String, bool, BTreeMap<String, String>) {
    run(Machine::unix(files, Box::new(judge)), patch).await
}

async fn run(machine: Machine, patch: &str) -> (String, bool, BTreeMap<String, String>) {
    let (said, failed, machine) = on(machine, patch).await;
    (said, failed, machine.files)
}

/// The same, with the machine as it was left.
async fn on(machine: Machine, patch: &str) -> (String, bool, Machine) {
    let (target, serving) = machine.serve("linux", "/home/a", "/w").await;
    let patch = format!("*** Begin Patch\n{patch}*** End Patch\n");
    let (said, failed) = match apply(&target, &Patches::default(), &patch).await {
        Ok(result) => (text(&result).to_owned(), result.is_error),
        Err(error) => (error.message, true),
    };
    drop(target);
    (said, failed, serving.await.unwrap())
}

const MOVE: &str = "*** Update File: a.txt\n*** Move to: b/c/moved.txt\n@@\n-old\n+new\n Alpha\n";
const MOVE_ONTO_DELETED: &str =
    "*** Delete File: b.txt\n*** Update File: a.txt\n*** Move to: b.txt\n";
const SWAP: &str = "*** Update File: a.txt\n*** Move to: tmp.txt\n*** Update File: b.txt\n*** Move \
                    to: a.txt\n*** Update File: tmp.txt\n*** Move to: b.txt\n";
const SHIFT: &str = "*** Update File: b.txt\n*** Move to: z.txt\n*** Update File: a.txt\n*** Move \
                     to: b.txt\n*** Add File: a.txt\n+Fresh\n";
const INTO_ITS_OWN_FOLDER: &str = "*** Update File: a.txt\n*** Move to: a.txt/deep/in.txt\n";
const SEVERAL: &str = "*** Add File: 1.txt\n+One\n*** Update File: a.txt\n@@\n-old\n+new\n*** \
                       Delete File: b.txt\n*** Add File: z.txt\n+Last\n";

const A: &str = "old\nAlpha\n";
const B: &str = "Beta\n";

/// A patch, the words it keeps and the files it leaves.
type Case = (
    &'static str,
    &'static [&'static str],
    Vec<(&'static str, &'static str)>,
);

/// Each patch over `a.txt` and `b.txt`, as a [`Case`].
fn patches() -> Vec<Case> {
    vec![
        (
            MOVE,
            &["Alpha", "Beta"],
            vec![("/w/b.txt", B), ("/w/b/c/moved.txt", "new\nAlpha\n")],
        ),
        (MOVE_ONTO_DELETED, &["Alpha"], vec![("/w/b.txt", A)]),
        (
            SWAP,
            &["Alpha", "Beta"],
            vec![("/w/a.txt", B), ("/w/b.txt", A)],
        ),
        (
            SHIFT,
            &["Alpha", "Beta"],
            vec![("/w/a.txt", "Fresh\n"), ("/w/b.txt", A), ("/w/z.txt", B)],
        ),
        (
            INTO_ITS_OWN_FOLDER,
            &["Alpha", "Beta"],
            vec![("/w/a.txt/deep/in.txt", A), ("/w/b.txt", B)],
        ),
        (
            SEVERAL,
            &["Alpha"],
            vec![
                ("/w/1.txt", "One\n"),
                ("/w/a.txt", "new\nAlpha\n"),
                ("/w/z.txt", "Last\n"),
            ],
        ),
    ]
}

fn before() -> [(&'static str, &'static str); 2] {
    [("/w/a.txt", A), ("/w/b.txt", B)]
}

#[tokio::test]
async fn a_patch_that_meets_no_failure_leaves_what_it_says_and_no_spare_file() {
    for (patch, _, after) in patches() {
        let (said, failed, files) = patched(&before(), patch, |_, _, _| Fate::Done).await;
        assert!(!failed, "{patch}\n{said}");
        assert!(said.starts_with("Success."), "{said}");
        assert!(!said.contains("spare"), "{said}");
        let after: BTreeMap<String, String> = after
            .iter()
            .map(|(path, text)| ((*path).to_owned(), (*text).to_owned()))
            .collect();
        assert_eq!(files, after, "{patch}");
    }
}

#[tokio::test]
async fn whatever_step_fails_no_kept_text_is_lost_and_the_answer_names_what_changed() {
    for (patch, kept, _) in patches() {
        for fate in [Fate::Refused, Fate::Late, Fate::LostBefore, Fate::LostAfter] {
            for step in 0..40 {
                // From that step on: a disk stays full, a folder stays locked.
                let judge = move |at: usize, _: &str, _: &str| {
                    if at >= step { fate } else { Fate::Done }
                };
                let (said, failed, files) = patched(&before(), patch, judge).await;
                let case = format!("{fate:?} from call {step} of\n{patch}\nsaid: {said}\n");
                for word in kept {
                    let held = files.values().any(|text| text.contains(word));
                    assert!(held, "{word} is nowhere: {files:?}\n{case}");
                }
                if failed {
                    assert_names_changes(&said, &before(), &files, &case);
                }
            }
        }
    }
}

#[tokio::test]
async fn one_refused_step_loses_nothing_either() {
    for (patch, kept, _) in patches() {
        for step in 0..40 {
            let judge = move |at: usize, _: &str, _: &str| {
                if at == step {
                    Fate::Refused
                } else {
                    Fate::Done
                }
            };
            let (said, failed, files) = patched(&before(), patch, judge).await;
            let case = format!("call {step} refused of\n{patch}\nsaid: {said}\n");
            for word in kept {
                let held = files.values().any(|text| text.contains(word));
                assert!(held, "{word} is nowhere: {files:?}\n{case}");
            }
            if failed {
                assert_names_changes(&said, &before(), &files, &case);
            }
        }
    }
}

/// Every file made, changed or gone since `before` is named by the answer.
fn assert_names_changes(
    said: &str,
    before: &[(&str, &str)],
    files: &BTreeMap<String, String>,
    case: &str,
) {
    let before: BTreeMap<&str, &str> = before.iter().copied().collect();
    let paths = before
        .keys()
        .copied()
        .chain(files.keys().map(String::as_str));
    for path in paths {
        if before.get(path).copied() == files.get(path).map(String::as_str) {
            continue;
        }
        let name = path.trim_start_matches("/w/");
        let named = said.lines().any(|line| {
            ["A ", "M ", "D "]
                .iter()
                .any(|flag| line.strip_prefix(flag) == Some(name))
                || line == format!("Whether `{name}` was changed is not known.")
                || line.ends_with(&format!("in `{name}`."))
        });
        assert!(named, "{path} changed and is not named\n{case}");
    }
}

#[tokio::test]
async fn the_answer_says_what_was_changed_and_what_was_not() {
    let refuse_z = |_: usize, method: &str, path: &str| {
        if path == "z.txt" && method == "_ai.localix/files/write" {
            Fate::Refused
        } else {
            Fate::Done
        }
    };
    let (said, failed, _) = patched(&before(), SEVERAL, refuse_z).await;
    assert!(failed);
    assert_eq!(
        said,
        "`z.txt`: Internal error\nAlready changed:\nA 1.txt\nM a.txt\nNot changed:\nA z.txt\nD \
         b.txt"
    );
}

#[tokio::test]
async fn a_swap_that_stops_half_way_says_where_the_other_text_is() {
    let once = |_: usize, method: &str, path: &str| {
        if method == "_ai.localix/files/write" && path.starts_with("b.txt") {
            Fate::Refused
        } else {
            Fate::Done
        }
    };
    let (said, failed, files) = patched(&before(), SWAP, once).await;
    assert!(failed);
    assert_eq!(
        said,
        "`b.txt`: Internal error\nAlready changed:\nM a.txt\nNot changed:\nM b.txt\nThe text \
         `a.txt` had before the patch is kept beside it, in `a.txt.before-patch`."
    );
    assert_eq!(files["/w/a.txt.before-patch"], A);
}

#[tokio::test]
async fn a_move_that_cannot_be_made_puts_back_the_file_whose_place_it_took() {
    for patch in [MOVE_ONTO_DELETED, INTO_ITS_OWN_FOLDER] {
        for refused in ["_ai.localix/files/copy", "_ai.localix/files/write"] {
            let judge = move |_: usize, method: &str, _: &str| {
                if method == refused {
                    Fate::Refused
                } else {
                    Fate::Done
                }
            };
            let (said, failed, files) = patched(&before(), patch, judge).await;
            assert!(failed && said.contains("Nothing was changed"), "{said}");
            let left: Vec<(&str, &str)> = files.iter().map(|(at, text)| (&**at, &**text)).collect();
            assert_eq!(left, before(), "{said}");
        }
    }
}

#[tokio::test]
async fn a_spare_file_never_takes_the_name_of_another() {
    let mut files = before().to_vec();
    files.push(("/w/a.txt.before-patch", "Mine\n"));
    let (said, failed, left) = patched(&files, SWAP, |_, _, _| Fate::Done).await;
    assert!(!failed, "{said}");
    assert_eq!(left.len(), 3, "{left:?}");
    assert_eq!(left["/w/a.txt.before-patch"], "Mine\n");
}

#[tokio::test]
async fn a_move_onto_a_file_that_is_there_changes_nothing() {
    let onto = "*** Update File: a.txt\n*** Move to: b.txt\n";
    let (said, failed, files) = patched(&before(), onto, |_, _, _| Fate::Done).await;
    assert!(failed);
    assert!(said.contains("already exists"), "{said}");
    assert_eq!(files.len(), 2);
    assert_eq!((&*files["/w/a.txt"], &*files["/w/b.txt"]), (A, B));
}

#[tokio::test]
async fn a_moved_file_someone_changed_meanwhile_is_not_deleted() {
    let mut machine = Machine::unix(&before(), Box::new(|_, _, _| Fate::Done));
    machine.after_write = Some(|files| {
        files.insert("/w/a.txt".to_owned(), "Theirs\n".to_owned());
    });
    let (said, failed, files) = run(machine, MOVE).await;
    assert!(failed, "{said}");
    assert!(said.contains("`a.txt`: changed while"), "{said}");
    assert_eq!(files["/w/a.txt"], "Theirs\n");
    assert_eq!(files["/w/b/c/moved.txt"], "new\nAlpha\n");
}

#[tokio::test]
async fn a_move_whose_text_cannot_be_written_leaves_no_copy_behind_or_names_it() {
    // A disk with no room for the new text: the file was copied to its new place by then.
    let mut copied = false;
    let full = move |_: usize, method: &str, _: &str| {
        copied |= method == "_ai.localix/files/copy";
        if copied && method == "_ai.localix/files/write" {
            Fate::Refused
        } else {
            Fate::Done
        }
    };
    let (said, failed, files) = patched(&before(), MOVE, full).await;
    assert!(failed && said.contains("Nothing was changed"), "{said}");
    let paths: Vec<&str> = files.keys().map(String::as_str).collect();
    assert_eq!(paths, ["/w/a.txt", "/w/b.txt"], "{said}");

    let nor_deleted = |_: usize, method: &str, _: &str| match method {
        "_ai.localix/files/write" | "_ai.localix/files/delete" => Fate::Refused,
        _ => Fate::Done,
    };
    let onto = "*** Update File: a.txt\n*** Move to: c.txt\n";
    let (said, _, files) = patched(&before(), onto, nor_deleted).await;
    assert_eq!(files["/w/c.txt"], A);
    let last = said.lines().last();
    assert_eq!(last, Some("A copy of `a.txt` may be left in `c.txt`."));
}
