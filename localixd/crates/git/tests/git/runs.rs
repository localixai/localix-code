//! Every run of git each operation makes, whole and in order: its arguments, how its paths are
//! read, its limit, deadline and input, and what the operation then answers, against the recording
//! `tests/fixtures/runs.txt`. They run on a person's repository, so the recording changes only
//! with a change of what is asked of git. Each operation is recorded twice: with the daemon's
//! folder outside the repository, and inside it.

use std::fmt::Write as _;

use localixd_contracts::access::PathFlavor;
use localixd_contracts::ext::files::Root;
use localixd_contracts::ext::git::{
    CommitHash, GitBlock, GitBlockAction, LogLimit, LogSkip, PatchOf,
};
use localixd_contracts::wire::Count;
use localixd_git::{
    Answer, Apply, Asking, Commit, Diff, Discard, Everything, Exit, Hide, Log, Making,
    OUTPUT_BYTES, Op, Patch, Plan, READ_DEADLINE, Reach, Remote, Show, Shown, Stage, Step, Unstage,
    Whole, status,
};

use super::support::{FIXED, branch, entry, message, paths};

/// A file's diff with the whole file as context, one line of it changed.
const CHANGED: &str =
    "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1,1 +1,1 @@\n-a\n+b\n";

/// A scripted git: what its repository is like.
#[derive(Clone, Copy)]
struct Git {
    /// It has a commit.
    born: bool,
    /// Its branch has an upstream.
    upstream: bool,
    /// The base branch asked for exists.
    base: bool,
    /// What `diff --cached --quiet` exits with.
    staged: i32,
    /// What a file's diff prints.
    diff: &'static str,
    /// What `ls-files` lists.
    listed: &'static str,
}

const GIT: Git = Git {
    born: true,
    upstream: true,
    base: true,
    staged: 1,
    diff: CHANGED,
    listed: "a.txt\0new/\0.localixd/daemon.db\0",
};

impl Git {
    fn answer(self, plan: &Plan) -> Answer {
        let args: Vec<&str> = plan.args().skip(FIXED).collect();
        let found = |found: bool, out| if found { (0, out) } else { (1, "") };
        let (code, out) = match args.as_slice() {
            ["rev-parse", "--show-toplevel"] => (0, "/work/repo\n"),
            ["rev-parse", "--show-toplevel", "--show-prefix"] => (0, "/work/repo\n\n"),
            ["rev-parse", .., "HEAD^{commit}"] => found(self.born, "abc123\n"),
            ["rev-parse", .., "--end-of-options", _] => found(self.base, "def456\n"),
            ["rev-parse", .., "@{u}"] => found(self.upstream, "origin/main\n"),
            ["diff", "--cached", "--quiet"] => (self.staged, ""),
            ["diff", "--quiet", ..] => (1, ""),
            ["diff", "--numstat", ..] => (0, "3\t1\ta.txt\0"),
            ["diff", ..] => (0, self.diff),
            ["ls-files", ..] => (0, self.listed),
            ["status", ..] => (0, "# branch.head main\0? b.txt\0? .localixd/daemon.db\0"),
            ["config", ..] => (0, "Ana\n"),
            ["remote", ..] => (0, "origin\n"),
            ["hash-object", ..] => (0, "4b825d\n"),
            _ => (0, ""),
        };
        Answer {
            exit: Exit::Code(code),
            out: out.as_bytes().to_vec(),
            err: Vec::new(),
            cut: false,
        }
    }

    /// `step` driven to its end: a line for each run, then what it answered.
    fn record<O: Op>(self, out: &mut String, name: &str, mut step: Step<O>)
    where
        O::Output: std::fmt::Debug,
    {
        writeln!(out, "{name}").unwrap();
        loop {
            match step {
                Step::Run(plan, op) => {
                    writeln!(out, "  {}", said(&plan)).unwrap();
                    step = op.ran(self.answer(&plan));
                }
                Step::Done(done) => return writeln!(out, "  = {done:?}").unwrap(),
            }
        }
    }
}

/// A run's own arguments, one with a space quoted, and what of it differs from a read with
/// literal paths.
fn said(plan: &Plan) -> String {
    let quoted = |arg: &str| {
        if arg.contains(' ') {
            format!("'{arg}'")
        } else {
            arg.to_owned()
        }
    };
    let args: Vec<String> = plan.args().skip(FIXED).map(quoted).collect();
    let mut said = args.join(" ");
    let magic = (plan.environment(&[]))
        .any(|(name, value)| name == "GIT_LITERAL_PATHSPECS" && value == "0");
    if magic {
        said.push_str(" [magic]");
    }
    if plan.limit() != OUTPUT_BYTES {
        write!(said, " [{} bytes]", plan.limit()).unwrap();
    }
    if plan.deadline() != READ_DEADLINE {
        write!(said, " [{} s]", plan.deadline().as_secs()).unwrap();
    }
    if let Some(input) = plan.input() {
        write!(said, " < {:?}", String::from_utf8_lossy(input)).unwrap();
    }
    said
}

fn reads(out: &mut String, root: &Root, hide: &Hide) {
    let asking = Asking {
        counts: true,
        ignored: true,
    };
    writeln!(out, "status").unwrap();
    let read = status(root, hide, asking).drive(|plan| {
        writeln!(out, "  {}", said(plan)).unwrap();
        GIT.answer(plan)
    });
    writeln!(out, "  = {read:?}").unwrap();
    let a = entry("a.txt");
    let diff = |shown| Diff::start(root, &a, shown, hide);
    GIT.record(out, "diff", diff(Shown::default()));
    let empty = Git { diff: "", ..GIT };
    empty.record(out, "diff: new file", diff(Shown::default()));
    let renamed = Shown {
        staged: true,
        whole: true,
        from: Some(entry("old.txt")),
    };
    GIT.record(out, "diff: staged rename, whole", diff(renamed));
    let unborn = Git { born: false, ..GIT };
    let baseless = Git { base: false, ..GIT };
    let log = |base| {
        let (skip, limit) = (LogSkip::new(3).unwrap(), LogLimit::new(7).unwrap());
        Log::start(root, skip, limit, base)
    };
    GIT.record(out, "log", log(None));
    GIT.record(out, "log: since", log(Some(branch("main"))));
    baseless.record(out, "log: since nothing", log(Some(branch("main"))));
    let patch = |of| Patch::start(root, of, hide);
    GIT.record(out, "patch: work tree", patch(PatchOf::WorkTree));
    unborn.record(out, "patch: work tree, unborn", patch(PatchOf::WorkTree));
    GIT.record(out, "patch: staged", patch(PatchOf::Staged));
    unborn.record(out, "patch: staged, unborn", patch(PatchOf::Staged));
    let since = || patch(PatchOf::Since(branch("main")));
    GIT.record(out, "patch: since", since());
    unborn.record(out, "patch: since, unborn", since());
    baseless.record(out, "patch: since nothing", since());
    let commit = CommitHash::try_from("abc123".to_owned()).unwrap();
    GIT.record(out, "show", Show::start(root, &commit, hide));
}

fn changes(out: &mut String, root: &Root, hide: &Hide) {
    let unborn = Git { born: false, ..GIT };
    let two = paths(&["a.txt", "dir/a b.txt"]);
    GIT.record(out, "stage", Stage::start(root, &two, hide));
    GIT.record(out, "unstage", Unstage::start(root, &two, hide));
    unborn.record(out, "unstage: unborn", Unstage::start(root, &two, hide));
    let new = |all| Commit::start(root, Making::New(message("why")), all, hide);
    let amend = |with| Commit::start(root, Making::Amend(with), false, hide);
    GIT.record(out, "commit", new(false));
    GIT.record(out, "commit: all", new(true));
    Git { staged: 0, ..GIT }.record(out, "commit: nothing staged", new(false));
    Git { staged: 128, ..GIT }.record(out, "commit: diff failed", new(false));
    GIT.record(out, "commit: amend", amend(None));
    GIT.record(out, "commit: amend, reworded", amend(Some(message("why"))));
    unborn.record(out, "commit: amend, unborn", amend(None));
    let discard = |trash| Discard::start(root, &two, trash, hide);
    GIT.record(out, "discard", discard(false));
    GIT.record(out, "discard: to trash", discard(true));
    Git { listed: "", ..GIT }.record(out, "discard: nothing", discard(false));
    let whole = |what| Whole::start(root, what, hide);
    GIT.record(out, "whole: stage", whole(Everything::Stage));
    GIT.record(out, "whole: unstage", whole(Everything::Unstage));
    unborn.record(out, "whole: unstage, unborn", whole(Everything::Unstage));
    for trash in [false, true] {
        let name = format!("whole: discard, trash {trash}");
        GIT.record(out, &name, whole(Everything::Discard { trash }));
    }
    let one = Count::new(1).unwrap();
    let block = GitBlock {
        old_start: one,
        old_lines: one,
        new_start: one,
        new_lines: one,
        lines: vec!["-a".to_owned(), "+b".to_owned()],
    };
    let (a, old) = (entry("a.txt"), entry("old.txt"));
    for action in [
        GitBlockAction::Stage,
        GitBlockAction::Unstage,
        GitBlockAction::Revert,
    ] {
        let step = Apply::start(root, (&a, Some(&old)), action, block.clone(), hide);
        GIT.record(out, &format!("apply: {action:?}"), step);
    }
    for reach in [Reach::Fetch, Reach::Pull, Reach::Push] {
        GIT.record(out, &format!("{reach:?}"), Remote::start(root, reach));
    }
    let alone = Git {
        upstream: false,
        ..GIT
    };
    alone.record(out, "Push: no upstream", Remote::start(root, Reach::Push));
}

#[test]
fn every_operation_runs_git_as_recorded() {
    let root = Root::try_from("/work/repo".to_owned()).unwrap();
    let mut out = String::new();
    for home in ["/home/ana/.localixd", "/work/repo/.localixd"] {
        writeln!(out, "# {home}").unwrap();
        let hide = Hide::new([home.to_owned()], PathFlavor::Posix);
        reads(&mut out, &root, &hide);
        changes(&mut out, &root, &hide);
    }
    assert!(out == include_str!("../fixtures/runs.txt"), "{out}");
}
