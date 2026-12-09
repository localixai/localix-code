//! Tests of `host`.

use super::*;

#[test]
fn a_tab_gone_leaves_no_project_or_detail_behind() {
    let shared = events::fresh();
    for key in ["f3", "f4", "t3"] {
        crate::lock(&shared.groups).insert(key.into(), "proj".into());
        crate::lock(&shared.details).insert(key.into(), "make".into());
    }
    shared.forget(&[Key(crate::browser::FILE + 3)]);
    let groups = crate::lock(&shared.groups);
    assert!(!groups.contains_key("f3") && !crate::lock(&shared.details).contains_key("f3"));
    // Another file, and a terminal of the same number, are kept.
    assert!(groups.contains_key("f4") && groups.contains_key("t3"));
}

/// A window's layout as a person who works a lot has it: `projects` projects of `sessions`
/// work sessions each, a session a stack of eight documents and terminals and its chat.
fn busy(shared: &Shared, projects: usize, sessions: usize) {
    use crate::layout::{Share, Tree};
    let mut kept = crate::lock(&shared.arranged);
    let mut pane = 0u32;
    for project in 0..projects {
        let tabs = (0..sessions)
            .map(|session| {
                let panes: Vec<String> = (0..8)
                    .map(|_| {
                        pane += 1;
                        format!("t{pane}")
                    })
                    .collect();
                let chat = format!("f{}", 10_000 + pane);
                let mut all = panes.clone();
                all.push(chat.clone());
                Arranging {
                    tree: Tree::Branch {
                        across: true,
                        children: vec![
                            Share {
                                share: 0.6,
                                tree: Tree::Stack {
                                    panes: panes.clone(),
                                    shown: panes[3].clone(),
                                },
                            },
                            Share {
                                share: 0.4,
                                tree: Tree::leaf(chat),
                            },
                        ],
                    },
                    focused: Some(panes[3].clone()),
                    docs: panes,
                    all,
                    whole: false,
                    work: i64::try_from(session).unwrap(),
                    named: Some(format!("Session {session}")),
                }
            })
            .collect();
        let group = format!("p{project}");
        let one = Arranged {
            window: 0,
            group: group.clone(),
            shown: None,
            tabs,
        };
        kept.insert((0, group), one.into());
    }
}

/// What a switch between work sessions costs in copies of the window's layout: each copy taken
/// on the way (the click, the project kept, the split kept, the strip drawn), timed on a busy
/// window. Run with `cargo test --release --lib switching_costs -- --ignored --nocapture`.
#[test]
#[ignore = "a measurement: prints its figures"]
fn switching_costs_measured() {
    let shared = events::fresh();
    busy(&shared, 4, 15);
    let rounds = 2_000u32;
    let started = std::time::Instant::now();
    for _ in 0..rounds {
        let copies: Vec<_> = (0..4).map(|_| shared.arranged_here()).collect();
        std::hint::black_box(copies);
    }
    let each = started.elapsed() / rounds;
    println!("a switch's 4 copies of a layout of 4 projects x 15 sessions: {each:?}");
}
