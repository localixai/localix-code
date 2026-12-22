//! A patch over the files of a Windows computer, found and made by its own paths.

use super::{A, apply, text};
use crate::patches::Patches;
use crate::rig::{Fate, Machine};

#[tokio::test]
async fn a_windows_computers_files_are_found_by_its_own_paths() {
    for (given, root, name) in [
        ("src/a.rs", "C:\\work\\src", "a.rs"),
        ("C:/work/src/a.rs", "C:\\work\\src", "a.rs"),
        ("..\\work\\src\\a.rs", "C:\\work\\src", "a.rs"),
        ("~/a.rs", "C:\\Users\\me", "a.rs"),
    ] {
        let machine = Machine::new(
            '\\',
            &["C:\\", "C:\\Users\\me", "C:\\work", "C:\\work\\src"],
            &[("C:\\work\\src\\a.rs", A), ("C:\\Users\\me\\a.rs", A)],
            Box::new(|_, _, _| Fate::Done),
        );
        let (target, serving) = machine.serve("win32", "C:\\Users\\me", "C:\\work").await;
        let patch =
            format!("*** Begin Patch\n*** Update File: {given}\n@@\n-old\n+new\n*** End Patch");
        let said = apply(&target, &Patches::default(), &patch).await.unwrap();
        assert!(!said.is_error, "{given}: {}", text(&said));
        drop(target);
        let machine = serving.await.unwrap();
        assert_eq!(
            machine.reads,
            [(root.to_owned(), name.to_owned())],
            "{given}"
        );
    }
}

#[tokio::test]
async fn a_new_folder_on_a_windows_computer_is_made() {
    let machine = Machine::new(
        '\\',
        &["C:\\", "C:\\work"],
        &[],
        Box::new(|_, _, _| Fate::Done),
    );
    let (target, serving) = machine.serve("win32", "C:\\Users\\me", "C:\\work").await;
    let patch = "*** Begin Patch\n*** Add File: x/y/a.rs\n+new\n*** End Patch";
    let said = apply(&target, &Patches::default(), patch).await.unwrap();
    assert!(text(&said).contains("A x\\y\\a.rs"), "{}", text(&said));
    drop(target);
    let files = serving.await.unwrap().files;
    assert_eq!(files["C:\\work\\x\\y\\a.rs"], "new\n");
}
