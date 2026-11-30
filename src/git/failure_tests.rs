//! Tests of `failure`, from what Git 2.50 prints when an operation fails: the common cases get a
//! title and a hint, anything else the operation's title and Git's last error line.

use super::{failure, last_lines};

#[test]
fn nothing_to_commit() {
    let said = "On branch main\nnothing to commit, working tree clean\n";
    let told = failure("Commit", said);
    assert_eq!(told.title, "Nothing to commit");
    assert_eq!(told.line, "nothing to commit, working tree clean");
    assert_eq!(told.hint.as_deref(), Some("Stage changes first."));
}

#[test]
fn who_the_author_is() {
    let said = concat!(
        "Author identity unknown\n\n*** Please tell me who you are.\n\nRun\n\n",
        "  git config --global user.email \"you@example.com\"\n",
        "fatal: unable to auto-detect email address (got 'me@mac.(none)')\n",
    );
    let told = failure("Commit", said);
    assert_eq!(told.title, "Commit failed");
    assert_eq!(
        told.line,
        "fatal: unable to auto-detect email address (got 'me@mac.(none)')"
    );
    assert!(told.hint.unwrap().contains("user.email"));
}

#[test]
fn a_hook_that_failed_says_its_own_words() {
    let said = "Running lint...\nsrc/a.rs:3: unused variable\nlint failed\n";
    let told = failure("Commit", said);
    assert_eq!(told.title, "A hook stopped the commit");
    assert_eq!(told.line, "lint failed");
    assert_eq!(told.output, said.trim_end());
}

#[test]
fn a_push_rejected_asks_for_a_pull() {
    let said = concat!(
        "To github.com:me/x.git\n",
        " ! [rejected]        main -> main (fetch first)\n",
        "error: failed to push some refs to 'github.com:me/x.git'\n",
        "hint: Updates were rejected because the remote contains work that you do not\n",
    );
    let told = failure("Push", said);
    assert_eq!(told.title, "Push rejected");
    assert_eq!(
        told.line,
        "error: failed to push some refs to 'github.com:me/x.git'"
    );
    assert_eq!(told.hint.as_deref(), Some("Pull first, then push."));
}

#[test]
fn merge_conflicts_credentials_upstream_and_not_a_repository() {
    let conflict = failure(
        "Pull",
        "Auto-merging a.rs\nCONFLICT (content): Merge conflict in a.rs\nAutomatic merge failed; fix conflicts and then commit the result.\n",
    );
    assert_eq!(conflict.title, "Merge conflicts");
    let credentials = failure(
        "Fetch",
        "fatal: could not read Username for 'https://github.com': terminal prompts disabled\n",
    );
    assert_eq!(credentials.title, "Fetch failed");
    assert_eq!(
        credentials.hint.as_deref(),
        Some("Git needs credentials. Run the command once in a terminal.")
    );
    let upstream = failure(
        "Pull",
        "There is no tracking information for the current branch.\nPlease specify which branch you want to merge with.\n",
    );
    assert_eq!(upstream.title, "No upstream branch");
    let none = failure(
        "Fetch",
        "fatal: not a git repository (or any of the parent directories): .git\n",
    );
    assert_eq!(none.title, "Not a Git repository");
}

#[test]
fn anything_else_is_the_operation_and_its_last_error_line() {
    let said = "warning: x\nerror: first\nsome detail\nfatal: last one\ntrailing words\n";
    let told = failure("Checkout", said);
    assert_eq!(told.title, "Checkout failed");
    assert_eq!(told.line, "fatal: last one");
    assert_eq!(told.hint, None);
    let quiet = failure("Fetch", "");
    assert_eq!(quiet.line, "Git said nothing.");
}

#[test]
fn the_output_keeps_its_last_200_lines() {
    let long = (0..250)
        .map(|at| format!("line {at}"))
        .collect::<Vec<_>>()
        .join("\n");
    let kept = last_lines(&long, 200);
    assert_eq!(kept.lines().count(), 200);
    assert!(kept.starts_with("line 50\n"));
    assert!(kept.ends_with("line 249"));
}
