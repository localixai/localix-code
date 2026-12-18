//! Strict argument extraction for MCP tool calls: tracks every consumed key so unexpected keys
//! are refused with an actionable message naming the valid parameters.

use std::collections::BTreeSet;

use serde_json::{Map, Value};

use crate::catalog::Refusal;

pub(crate) struct Arguments<'a> {
    given: &'a Map<String, Value>,
    taken: BTreeSet<&'static str>,
}

fn bad(message: String) -> Refusal {
    Refusal::BadArguments(message)
}

impl<'a> Arguments<'a> {
    pub(crate) const fn new(given: &'a Map<String, Value>) -> Self {
        Self {
            given,
            taken: BTreeSet::new(),
        }
    }

    fn take(&mut self, name: &'static str) -> Option<&'a Value> {
        self.taken.insert(name);
        self.given.get(name).filter(|v| !v.is_null())
    }

    pub(crate) fn text(&mut self, name: &'static str) -> Result<String, Refusal> {
        self.optional_text(name)?
            .ok_or_else(|| bad(format!("`{name}` is required: a string")))
    }

    pub(crate) fn optional_text(&mut self, name: &'static str) -> Result<Option<String>, Refusal> {
        match self.take(name) {
            None => Ok(None),
            Some(Value::String(text)) => Ok(Some(text.clone())),
            Some(_) => Err(bad(format!("`{name}` must be a string"))),
        }
    }

    pub(crate) fn optional_count(
        &mut self,
        name: &'static str,
        min: u64,
        max: u64,
    ) -> Result<Option<u64>, Refusal> {
        let Some(value) = self.take(name) else {
            return Ok(None);
        };
        match value.as_u64().filter(|n| (min..=max).contains(n)) {
            Some(n) => Ok(Some(n)),
            None if max == u64::MAX => Err(bad(format!(
                "`{name}` must be a whole number, {min} or more"
            ))),
            None => Err(bad(format!(
                "`{name}` must be a whole number from {min} to {max}"
            ))),
        }
    }

    pub(crate) fn optional_flag(&mut self, name: &'static str) -> Result<Option<bool>, Refusal> {
        match self.take(name) {
            None => Ok(None),
            Some(Value::Bool(flag)) => Ok(Some(*flag)),
            Some(_) => Err(bad(format!("`{name}` must be true or false"))),
        }
    }

    pub(crate) fn finish(self) -> Result<(), Refusal> {
        match self.given.keys().find(|k| !self.taken.contains(k.as_str())) {
            None => Ok(()),
            Some(extra) => {
                let known: Vec<&str> = self.taken.iter().copied().collect();
                Err(bad(format!(
                    "`{extra}` is not an argument of this tool (it takes: {})",
                    if known.is_empty() {
                        "none".to_owned()
                    } else {
                        known.join(", ")
                    }
                )))
            }
        }
    }
}
