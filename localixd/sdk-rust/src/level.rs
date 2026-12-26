//! How long an agent thinks before it answers: the levels it offers, and the one a question is to be
//! answered at.

use tokio::io::{AsyncRead, AsyncWrite};

use crate::ask::{NoAnswer, Question};
use crate::calm::{choices, select, set};
use crate::connection::Connection;
use crate::protocol::types::{SessionConfigOption, SessionConfigOptionSelect};

/// What ACP calls such an option.
const THOUGHT: &str = "thought_level";
/// The names agents have for it, where one does not say what its option is.
pub(crate) const NAMES: [&str; 3] = ["reasoning_effort", THOUGHT, "effort"];

/// How long an agent can be told to think.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Level {
    /// What it is asked for by ([`Question::thinks`]).
    pub id: String,
    /// What a person knows it by.
    pub name: String,
}

impl Question {
    /// The level it is to be answered at, where the agent has it.
    pub(crate) fn level(&self) -> Option<&str> {
        self.thinks.as_deref().or(self.briefly.then_some("low"))
    }
}

/// The levels these options offer, in the agent's order; none where it has no such option.
pub(crate) fn levels(options: &[SessionConfigOption]) -> Vec<Level> {
    let all = offered(options).map(choices).unwrap_or_default();
    let all = all.into_iter().map(|one| Level {
        id: one.value.clone(),
        name: one.name.clone(),
    });
    all.collect()
}

/// Has the agent think at `level` where it offers that and thinks at another: the options the session has
/// then.
pub(crate) async fn put<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(
    on: &mut Connection<R, W>,
    session: &str,
    options: Vec<SessionConfigOption>,
    level: Option<&str>,
) -> Result<Vec<SessionConfigOption>, NoAnswer> {
    let Some((level, option)) = level.zip(offered(&options)) else {
        return Ok(options);
    };
    let has = choices(option).iter().any(|one| one.value == level);
    if !has || option.current_value == level {
        return Ok(options);
    }
    set(on, session, &option.config_id, level).await
}

fn offered(options: &[SessionConfigOption]) -> Option<&SessionConfigOptionSelect> {
    let named = |name: &&str| {
        options.iter().find_map(|option| match option {
            SessionConfigOption::Select(one) if one.config_id == *name => Some(one),
            _ => None,
        })
    };
    select(options, THOUGHT).or_else(|| NAMES.iter().find_map(named))
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::{Level, levels};

    fn select(id: &str, category: Option<&str>, options: &Value) -> Value {
        json!({"type": "select", "configId": id, "category": category, "name": id,
            "currentValue": "a", "options": options})
    }

    fn of(options: &Value) -> Vec<Level> {
        levels(&serde_json::from_value::<Vec<_>>(options.clone()).unwrap())
    }

    #[test]
    fn the_levels_are_those_of_the_option_that_says_so_else_of_one_of_its_names() {
        let level = |id: &str| json!({"value": id, "name": id.to_uppercase()});
        let is = |ids: &[&str]| {
            let all = ids.iter().map(|id| Level {
                id: (*id).to_owned(),
                name: id.to_uppercase(),
            });
            all.collect::<Vec<_>>()
        };
        let model = select("model", Some("model"), &json!([level("m")]));
        let named = select("effort", None, &json!([level("b"), level("a")]));
        let groups = json!([{"groupId": "g", "name": "G", "options": [level("c")]},
            {"groupId": "h", "name": "H", "options": [level("d")]}]);
        let said = select("pondering", Some("thought_level"), &groups);
        assert_eq!(of(&json!([model])), []);
        assert_eq!(of(&json!([model, named])), is(&["b", "a"]));
        assert_eq!(of(&json!([model, named, said])), is(&["c", "d"]));
    }
}
