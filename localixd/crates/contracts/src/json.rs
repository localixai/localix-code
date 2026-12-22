//! A JSON value written once, as the text it is sent as. What goes to many clients, or is kept to
//! be sent again, is serialized a single time and then shared: a clone copies no text, and a
//! connection puts its line together from the text as it is (`localixd-acp`).

use std::sync::Arc;

use serde::{Serialize, Serializer};
use serde_json::Value;
use serde_json::value::{RawValue, to_raw_value};

/// One JSON value as text: well formed by construction, since only a serializer or a parser makes
/// one.
#[derive(Debug, Clone)]
pub struct Json(Arc<RawValue>);

impl Json {
    /// `value` written.
    ///
    /// # Errors
    /// The serializer's, for a value JSON has no form for.
    pub fn of(value: &impl Serialize) -> Result<Self, serde_json::Error> {
        to_raw_value(value).map(|raw| Self(raw.into()))
    }

    /// `text`, once it is known to be one JSON value.
    ///
    /// # Errors
    /// The parser's, when it is not.
    pub fn parse(text: String) -> Result<Self, serde_json::Error> {
        RawValue::from_string(text).map(|raw| Self(raw.into()))
    }

    /// The text.
    #[must_use]
    pub fn as_str(&self) -> &str {
        self.0.get()
    }

    /// The value the text says, for a reader that looks into it or changes it.
    #[must_use]
    pub fn value(&self) -> Value {
        // What a serializer wrote reads back.
        serde_json::from_str(self.as_str()).unwrap_or_default()
    }

    /// Whether it is `null`.
    #[must_use]
    pub fn is_null(&self) -> bool {
        self.as_str() == "null"
    }
}

impl From<&Value> for Json {
    fn from(value: &Value) -> Self {
        // A `Value` holds nothing JSON has no form for.
        Self::of(value).unwrap_or_else(|_never| Self(RawValue::NULL.to_owned().into()))
    }
}

impl From<Value> for Json {
    fn from(value: Value) -> Self {
        Self::from(&value)
    }
}

/// As it is, inside whatever is being written (with `serde_json`'s serializers).
impl Serialize for Json {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.0.serialize(serializer)
    }
}

/// By what they say: the same text, or the same value written another way.
impl PartialEq for Json {
    fn eq(&self, other: &Self) -> bool {
        self.as_str() == other.as_str() || self.value() == other.value()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[derive(Serialize)]
    struct Around<'a> {
        params: &'a Json,
    }

    #[test]
    fn a_value_is_written_once_and_shared() {
        let json = Json::from(json!({ "b": [1, "é\n"], "a": null }));
        let again = json.clone();
        assert!(std::ptr::eq(json.as_str(), again.as_str()));
        assert_eq!(json.as_str(), r#"{"b":[1,"é\n"],"a":null}"#);
        assert_eq!(json.value(), json!({ "b": [1, "é\n"], "a": null }));
        let around = serde_json::to_string(&Around { params: &json }).unwrap();
        assert_eq!(around, r#"{"params":{"b":[1,"é\n"],"a":null}}"#);
    }

    #[test]
    fn two_are_the_same_by_what_they_say() {
        let one = Json::parse(r#"{"a":1,"b":2}"#.to_owned()).unwrap();
        let other = Json::parse(r#"{ "b": 2, "a": 1 }"#.to_owned()).unwrap();
        assert_eq!(one, other);
        assert_ne!(one, Json::from(json!({ "a": 1 })));
        assert!(Json::parse("{".to_owned()).is_err());
        assert!(Json::from(Value::Null).is_null());
    }
}
