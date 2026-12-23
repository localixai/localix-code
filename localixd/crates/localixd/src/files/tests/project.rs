//! A folder opened as a project, on a real tree: the nearest folder at or above it holding
//! `.git` (a folder, or a worktree's file) by its real path, else the folder itself; the walk up
//! never reaches the home, so a home kept under git takes in no folder below it, and the home
//! opened is its own project, said to be the home.

use localixd_core::{ProjectRead, RootKind};

use super::super::project::project;
use super::Folder;

fn root(path: &str, repo: bool, home: bool) -> ProjectRead {
    let kind = if home {
        RootKind::Home
    } else {
        RootKind::Folder
    };
    ProjectRead::Root {
        path: path.to_owned(),
        repo,
        kind,
    }
}

#[test]
fn a_folder_inside_a_repository_is_the_repository_else_itself() {
    let top = Folder::new();
    std::fs::create_dir_all(top.at("app/.git")).unwrap();
    std::fs::create_dir_all(top.at("app/src/deep")).unwrap();
    top.write("tree/.git", "gitdir: /elsewhere\n");
    std::fs::create_dir_all(top.at("notes")).unwrap();
    let app = top.at("app").to_str().unwrap().to_owned();
    assert_eq!(
        project(&top.at("app/src/deep"), None),
        root(&app, true, false)
    );
    assert_eq!(project(&top.at("app"), None), root(&app, true, false));
    let tree = top.at("tree").to_str().unwrap().to_owned();
    assert_eq!(project(&top.at("tree"), None), root(&tree, true, false));
    let notes = top.at("notes").to_str().unwrap().to_owned();
    assert_eq!(project(&top.at("notes"), None), root(&notes, false, false));
}

#[test]
fn the_walk_stops_below_the_home_and_the_home_is_its_own_project() {
    let home = Folder::new();
    std::fs::create_dir_all(home.at(".git")).unwrap();
    std::fs::create_dir_all(home.at("code/shop")).unwrap();
    let shop = home.at("code/shop").to_str().unwrap().to_owned();
    let at = Some(home.path.as_path());
    assert_eq!(
        project(&home.at("code/shop"), at),
        root(&shop, false, false)
    );
    assert_eq!(project(&home.path, at), root(&home.root(), true, true));
}

#[test]
fn a_link_is_followed_and_nothing_or_a_file_is_said_so() {
    let top = Folder::new();
    std::fs::create_dir_all(top.at("real")).unwrap();
    top.link("linked", &top.at("real"));
    top.write("file.txt", "");
    let real = top.at("real").to_str().unwrap().to_owned();
    assert_eq!(project(&top.at("linked"), None), root(&real, false, false));
    assert_eq!(project(&top.at("gone"), None), ProjectRead::Missing);
    assert_eq!(project(&top.at("file.txt"), None), ProjectRead::NotAFolder);
}
