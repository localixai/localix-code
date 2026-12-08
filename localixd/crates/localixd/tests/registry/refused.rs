//! A build refused (the Bun daemon's `install.test.ts` and `archive.test.ts`): a wrong digest, a
//! download over its cap, an archive past its unpacked size or count, one that climbs out of its
//! folder by name or by link, or a command not in it; and nothing left behind, nothing written
//! outside, from a tar or a zip.

use std::path::{Path, PathBuf};

use localixd::install::Limits;
use serde_json::json;

use super::install::{SCRIPT, Scratch, good, install, plan_for, routes};
use super::server::serve;
use super::tar::{Member, PACKS, tar_gz};

#[tokio::test(flavor = "multi_thread")]
async fn refuses_a_download_that_is_not_the_pinned_build_over_its_cap_or_not_found_leaving_nothing()
{
    let scratch = Scratch::new();
    let bytes = tar_gz(&good());
    let server = serve(routes("/agent.tar.gz", &bytes)).await;
    let wrong = plan_for(
        &scratch,
        &bytes,
        &json!({ "sha256": "c".repeat(64) }),
        &server.base,
    );
    assert!(
        install(&wrong, Limits::default())
            .await
            .unwrap_err()
            .contains("SHA-256")
    );
    assert_eq!(scratch.left_behind(), Vec::<PathBuf>::new());
    let capped = Limits {
        download: 64,
        ..Limits::default()
    };
    let plan = plan_for(&scratch, &bytes, &json!({}), &server.base);
    assert!(
        install(&plan, capped)
            .await
            .unwrap_err()
            .contains("larger than")
    );
    assert_eq!(scratch.left_behind(), Vec::<PathBuf>::new());
    let mut missing = plan.clone();
    missing.target.archive = format!("{}/none.tar.gz", server.base);
    assert!(
        install(&missing, Limits::default())
            .await
            .unwrap_err()
            .contains("404")
    );
    assert_eq!(scratch.left_behind(), Vec::<PathBuf>::new());
}

#[tokio::test(flavor = "multi_thread")]
async fn refuses_an_archive_past_its_unpacked_size_or_count_before_anything_is_written() {
    let scratch = Scratch::new();
    // 2 MiB of one byte compress to a few KiB: what a small archive that fills a disk looks like.
    let zeros: &'static str = Box::leak("\0".repeat(2 << 20).into_boxed_str());
    let bomb = tar_gz(&[Member::File("bin/agent".to_owned(), zeros, 0o755)]);
    let server = serve(routes("/agent.tar.gz", &bomb)).await;
    let plan = plan_for(&scratch, &bomb, &json!({}), &server.base);
    let small = Limits {
        bytes: 1 << 20,
        ..Limits::default()
    };
    assert!(
        install(&plan, small)
            .await
            .unwrap_err()
            .contains("unpacks to more than")
    );
    assert_eq!(scratch.left_behind(), Vec::<PathBuf>::new());
    let many: Vec<Member> = (0..12)
        .map(|at| Member::File(format!("f{at}"), "", 0o644))
        .collect();
    let bytes = tar_gz(&many);
    let server = serve(routes("/agent.tar.gz", &bytes)).await;
    let few = Limits {
        entries: 10,
        ..Limits::default()
    };
    let refused = install(&plan_for(&scratch, &bytes, &json!({}), &server.base), few)
        .await
        .unwrap_err();
    assert!(refused.contains("more than 10 entries"), "{refused}");
    assert_eq!(scratch.left_behind(), Vec::<PathBuf>::new());
}

/// Every way an archive's member may reach out of its folder, each as a tar and, where a zip can
/// say it (a zip has no hard link), as a zip.
fn escapes(outside: &Path) -> Vec<(&'static str, Vec<Member>)> {
    let out = |name: &str| format!("{}/{name}", outside.display());
    let outside = outside.display().to_string();
    vec![
        (
            "a name climbing out with ..",
            vec![Member::File("../escape".to_owned(), "x", 0o644)],
        ),
        (
            "an absolute name",
            vec![Member::File(out("abs"), "x", 0o644)],
        ),
        (
            "a link out of its folder",
            vec![Member::Link("bin/out".to_owned(), outside.clone())],
        ),
        (
            "a link climbing out",
            vec![Member::Link("bin/up".to_owned(), "../../..".to_owned())],
        ),
        (
            "a hard link to a file outside",
            vec![Member::Hard("bin/hard".to_owned(), out("target"))],
        ),
        (
            "a file written through a link out",
            vec![
                Member::Link("through".to_owned(), outside),
                Member::File("through/x".to_owned(), "x", 0o644),
            ],
        ),
        (
            "a file written through a link that stays inside",
            vec![
                Member::Link("inner".to_owned(), "bin".to_owned()),
                Member::File("inner/x".to_owned(), "x", 0o644),
            ],
        ),
    ]
}

/// Each escape is refused from the archive's own listing, before any member is written: the
/// words are the check's, never a tool's that stopped half way, and nothing appears outside.
#[tokio::test(flavor = "multi_thread")]
async fn refuses_every_way_out_of_its_folder_writing_nothing_outside_and_leaving_nothing() {
    let scratch = Scratch::new();
    let outside = scratch.outside();
    for (what, extra) in escapes(&outside) {
        for (path, pack) in PACKS {
            if path == "/agent.zip" && extra.iter().any(|m| matches!(m, Member::Hard(..))) {
                continue;
            }
            std::fs::create_dir_all(&outside).unwrap();
            std::fs::write(outside.join("target"), "the person's file").unwrap();
            let mut members = good();
            members.extend(extra.iter().cloned());
            let bytes = pack(&members);
            let server = serve(routes(path, &bytes)).await;
            let change = json!({ "archive": format!("https://example.com{path}") });
            let refused = install(
                &plan_for(&scratch, &bytes, &change, &server.base),
                Limits::default(),
            )
            .await
            .unwrap_err();
            let said = [
                "outside its folder",
                "link out",
                "hard link",
                "through a link",
            ];
            assert!(
                said.iter().any(|words| refused.contains(words)),
                "{what} ({path}): {refused}"
            );
            let written: Vec<_> = std::fs::read_dir(&outside)
                .unwrap()
                .flatten()
                .map(|entry| entry.file_name())
                .collect();
            assert_eq!(
                written,
                vec!["target"],
                "{what} ({path}): nothing written outside"
            );
            assert_eq!(
                std::fs::read_to_string(outside.join("target")).unwrap(),
                "the person's file"
            );
            assert!(!scratch.folder.path().join("escape").exists(), "{what}");
            assert_eq!(scratch.left_behind(), Vec::<PathBuf>::new(), "{what}");
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn refuses_a_command_not_in_the_archive_not_a_file_or_reached_through_a_link_out() {
    let scratch = Scratch::new();
    let bytes = tar_gz(&good());
    let server = serve(routes("/agent.tar.gz", &bytes)).await;
    let missing = install(
        &plan_for(
            &scratch,
            &bytes,
            &json!({ "cmd": "./bin/missing" }),
            &server.base,
        ),
        Limits::default(),
    )
    .await;
    assert!(missing.unwrap_err().contains("not in the archive"));
    let folder = install(
        &plan_for(&scratch, &bytes, &json!({ "cmd": "./bin" }), &server.base),
        Limits::default(),
    )
    .await;
    assert!(folder.unwrap_err().contains("not a file"));
    assert_eq!(scratch.left_behind(), Vec::<PathBuf>::new());
    let linked = tar_gz(&[Member::Link(
        "agent".to_owned(),
        "../../outside-agent".to_owned(),
    )]);
    std::fs::write(scratch.folder.path().join("outside-agent"), SCRIPT).unwrap();
    let server = serve(routes("/agent.tar.gz", &linked)).await;
    let through = install(
        &plan_for(
            &scratch,
            &linked,
            &json!({ "cmd": "./agent" }),
            &server.base,
        ),
        Limits::default(),
    )
    .await;
    assert!(through.unwrap_err().contains("link out"));
    assert_eq!(scratch.left_behind(), Vec::<PathBuf>::new());
}
