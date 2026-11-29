//! Tests of the settings layers the app names for coding agents (OpenCode), and of Gemini CLI,
//! which is named none.

use super::layers;
use crate::testing::Scratch;

#[test]
fn each_agent_is_named_a_file_of_the_apps_that_declares_its_server_by_the_bare_command() {
    let scratch = Scratch::new();
    let vars = layers(&|_| None, scratch.path());
    let names: Vec<&str> = vars.iter().map(|(name, _)| name.as_str()).collect();
    assert_eq!(names, ["OPENCODE_CONFIG"]);
    for (name, file) in &vars {
        let json: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(file).unwrap()).unwrap();
        let server = json["mcp"]["llxterm"]["command"].clone();
        assert_eq!(server, serde_json::json!(["llxterm", "mcp"]), "{name}");
        assert!(
            file.starts_with(&scratch.path().display().to_string()),
            "{file}"
        );
    }
}

#[test]
fn a_variable_the_person_set_is_left_as_it_is() {
    let scratch = Scratch::new();
    let theirs = |name: &str| (name == "OPENCODE_CONFIG").then(|| "/mine.json".to_string());
    let vars = layers(&theirs, scratch.path());
    assert!(
        vars.iter().all(|(name, _)| name != "OPENCODE_CONFIG"),
        "{vars:?}"
    );
    assert!(!scratch.path().join("opencode").exists());
}

#[test]
fn gemini_cli_is_named_no_system_file_since_it_skips_one_that_root_does_not_own() {
    // Gemini CLI reads its system settings and defaults only from a file whose folders root owns
    // and no one else may write, and says at every start that it skipped any other. A file of the
    // app's data folder is the person's, so naming one adds nothing and shows that warning.
    let scratch = Scratch::new();
    let vars = layers(&|_| None, scratch.path());
    assert!(
        vars.iter()
            .all(|(name, _)| !name.starts_with("GEMINI_CLI_")),
        "{vars:?}"
    );
    assert!(!scratch.path().join("gemini-cli").exists());
}
