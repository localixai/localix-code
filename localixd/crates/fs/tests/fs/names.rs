//! The names a real machine watch says (`localixd-files`'s `Watches::watch_names`, as the shell
//! follows the daemon's own folder, the install folders and its program): a file renamed over, a
//! deleted file, and a file in a folder made after the watch began are each named by their path.

use std::time::Duration;

use super::Folder;
use super::shell::Shell;

/// A fresh root with its names watched, the watch up: a write made before the system's stream
/// started is never said, so `ready` is written again until it is.
async fn watched() -> (Shell, Folder) {
    let root = Folder::new();
    std::fs::create_dir_all(root.at("p")).unwrap();
    let mut shell = Shell::new();
    shell.watch_names(&root.path).await;
    for _ in 0..30 {
        root.write("ready", "again");
        if shell
            .until(Duration::from_millis(300), |shell| shell.said_name("ready"))
            .await
        {
            shell.names.clear();
            return (shell, root);
        }
    }
    panic!("the watch never came up");
}

async fn named(shell: &mut Shell, name: &str) {
    let said = shell
        .until(Duration::from_secs(10), |shell| shell.said_name(name))
        .await;
    assert!(said, "{name} never named: {:?}", shell.names);
}

#[tokio::test]
async fn a_file_renamed_over_is_named() {
    let (mut shell, root) = watched().await;
    let path = root.write("p/a.jsonl", "old\n");
    let fresh = root.write("p/.a.tmp", "new\n");
    std::fs::rename(fresh, &path).unwrap();
    named(&mut shell, "p/a.jsonl").await;
}

#[tokio::test]
async fn a_deleted_file_is_named() {
    let (mut shell, root) = watched().await;
    let path = root.write("p/a.jsonl", "one\n");
    std::fs::remove_file(&path).unwrap();
    named(&mut shell, "p/a.jsonl").await;
}

#[tokio::test]
async fn a_file_in_a_folder_made_after_the_watch_began_is_named_by_its_path() {
    let (mut shell, root) = watched().await;
    root.write("fresh/deep/s.jsonl", "one\n");
    named(&mut shell, "fresh/deep/s.jsonl").await;
}
