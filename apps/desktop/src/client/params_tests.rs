//! Tests of `params`.

use super::*;

#[test]
fn a_callers_params_are_its_project_and_name_and_what_is_added() {
    let caller = Caller {
        project: PathBuf::from("/p"),
        agent: Some("chat".into()),
    };
    assert_eq!(
        caller.with(json!({"go": true})),
        json!({"project": "/p", "agent": "chat", "go": true})
    );
}

#[test]
fn a_caller_in_a_folder_of_a_repository_is_the_repositorys() {
    let scratch = crate::testing::Scratch::new();
    let repository = scratch.path().join("site");
    std::fs::create_dir_all(repository.join(".git")).unwrap();
    std::fs::create_dir_all(repository.join("src")).unwrap();
    assert_eq!(
        Caller::at(&repository.join("src"), None).project,
        repository
    );
}
