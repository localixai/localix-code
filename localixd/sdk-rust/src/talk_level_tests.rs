//! How long the agent thinks: chosen where it offers it, once the model is, and no error where it does
//! not.

use serde_json::{Value, json};

use super::{SET, Wire, mode, plain, select, served, stays};
use crate::ask::Question;
use crate::talk::Talk;

/// A daemon whose agent `x` has two models: `one` thinks in one way, `two` in three, by an option of
/// its own name, and starts with the longest. A session is made with `two`, and is resumed with `one`.
fn thinks(method: &str, params: &Value) -> Vec<Value> {
    let options = |two: bool, level: &str, mode_now: &str| {
        let (model, levels) = if two {
            ("x/two", &["low", "high", "max"][..])
        } else {
            ("x/one", &["medium"][..])
        };
        let mut effort = select("effort", level, levels);
        effort["category"] = json!("thought_level");
        json!([
            select("model", model, &["x/one", "x/two"]),
            effort,
            mode(mode_now)[0]
        ])
    };
    let value = params["value"].as_str();
    let options = match (method, params["configId"].as_str()) {
        ("session/resume", _) => options(false, "medium", "auto"),
        ("session/new", _) | (SET, Some("model")) => options(true, "max", "auto"),
        (SET, Some("effort")) => options(true, value.unwrap(), "auto"),
        (SET, _) => options(true, "high", "read-only"),
        _ => return plain(method, params),
    };
    let meta = json!({"ai.localix/kind": "aside"});
    vec![json!({"result": {"sessionId": "a", "configOptions": options, "_meta": meta}})]
}

/// What was set, in order, as a dialog of `about` was begun or gone on with, and its levels.
async fn begun(about: Question, again: bool) -> (Vec<String>, Vec<String>) {
    let dialog = async |on: &mut Wire| {
        if again {
            Talk::again(on, "a", &about).await.unwrap().0
        } else {
            Talk::begin(on, &about).await.unwrap()
        }
    };
    let (talk, sent) = served(dialog, thinks).await;
    let word = |one: &Value, key: &str| one["params"][key].as_str().unwrap().to_owned();
    let sets = sent.iter().filter(|one| one["method"] == SET);
    let sets = sets.map(|one| format!("{}={}", word(one, "configId"), word(one, "value")));
    let levels = talk.levels().iter().map(|level| level.id.clone());
    (sets.collect(), levels.collect())
}

fn about(thinks: Option<&str>) -> Question {
    Question {
        model: Some("x/two".to_owned()),
        thinks: thinks.map(str::to_owned),
        ..stays()
    }
}

#[tokio::test]
async fn the_level_is_set_after_the_model_and_before_the_calm_mode() {
    let (sets, levels) = begun(about(Some("high")), true).await;
    assert_eq!(sets, ["model=x/two", "effort=high", "mode=read-only"]);
    assert_eq!(levels, ["low", "high", "max"], "of the model it has now");
}

#[tokio::test]
async fn a_level_it_has_or_does_not_offer_is_not_set() {
    for thinks in [Some("max"), Some("medium"), Some("no such"), None] {
        let (sets, _) = begun(about(thinks), true).await;
        assert_eq!(sets, ["model=x/two", "mode=read-only"], "{thinks:?}");
    }
}

#[tokio::test]
async fn briefly_is_the_least_unless_a_level_is_named() {
    let briefly = |thinks| Question {
        briefly: true,
        ..about(thinks)
    };
    let (sets, _) = begun(briefly(None), true).await;
    assert_eq!(sets, ["model=x/two", "effort=low", "mode=read-only"]);
    let (sets, _) = begun(briefly(Some("high")), true).await;
    assert_eq!(sets, ["model=x/two", "effort=high", "mode=read-only"]);
}

/// It is made with its model, and this agent does not take a level with that.
#[tokio::test]
async fn one_begun_has_its_level_set_too() {
    let (sets, levels) = begun(about(Some("high")), false).await;
    assert_eq!(sets, ["effort=high", "mode=read-only"]);
    assert_eq!(levels, ["low", "high", "max"]);
}

#[tokio::test]
async fn an_agent_that_does_not_say_how_long_it_thinks_has_no_levels() {
    let begin = async |on: &mut Wire| Talk::begin(on, &about(Some("high"))).await.unwrap();
    let (talk, sent) = served(begin, plain).await;
    assert_eq!(talk.levels(), []);
    assert_eq!(
        super::methods(&sent),
        ["session/new", SET],
        "the mode alone"
    );
}
