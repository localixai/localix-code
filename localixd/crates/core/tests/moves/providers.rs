//! A harness that groups its own models by provider: each model in the daemon's picker keeps the
//! group's name in front and says its group and its own name under `ai.localix/provider`.

use serde_json::json;

use crate::rig::{CWD, Rig};

#[test]
fn a_harness_s_own_groups_reach_each_model_as_its_provider() {
    let mut rig = Rig::new();
    let me = rig.client();
    let req = rig.request(me, "session/new", json!({ "cwd": CWD, "mcpServers": [] }));
    let asked = rig.take("session/new");
    let select = json!({
        "configId": "model", "name": "Model", "category": "model", "type": "select",
        "currentValue": "openai/gpt",
        "options": [
            { "groupId": "openai", "name": "OpenAI", "options": [{ "value": "openai/gpt", "name": "GPT" }] },
            { "groupId": "local", "name": "Local", "options": [{ "value": "local/qwen", "name": "Qwen" }] },
        ],
    });
    rig.answer(
        &asked,
        json!({ "sessionId": "a-1", "configOptions": [select] }),
    );
    let answer = Rig::answer_to(&rig.drain(me), req).unwrap();
    let alpha = &answer["configOptions"][0]["options"][0];
    assert_eq!(alpha["groupId"], "fake");
    let models = alpha["options"].as_array().unwrap();
    assert_eq!(models.len(), 2);
    assert_eq!(models[0]["value"], "fake/openai/gpt");
    assert_eq!(
        models[0]["name"], "OpenAI · GPT",
        "a client that reads no _meta keeps the group"
    );
    assert_eq!(
        models[0]["_meta"]["ai.localix/provider"],
        json!({ "id": "openai", "name": "OpenAI", "model": "GPT" })
    );
    assert_eq!(
        models[1]["_meta"]["ai.localix/provider"],
        json!({ "id": "local", "name": "Local", "model": "Qwen" })
    );
}

#[test]
fn a_harness_without_groups_gives_its_models_no_provider() {
    let mut rig = Rig::new();
    let me = rig.client();
    let (answer, _) = crate::made_in_alpha(&mut rig, me);
    let model = &answer["configOptions"][0]["options"][0]["options"][0];
    assert_eq!(model["value"], "fake/fast");
    assert!(model["_meta"]["ai.localix/provider"].is_null());
}
