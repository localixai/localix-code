//! A computer's answer to one call, read without building what nobody asked for (S6). The computer
//! may be anyone's (`code-mcp` serves many accounts in one process), and a short text makes a tree
//! many times its size: a line is read as its id and the text of its result, one nobody waits for
//! is dropped as text, and a result is decoded straight into what its caller asked for.

use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::value::RawValue;

use crate::client::RpcCallError;

/// The most values one result holds to be decoded: several times those of the largest answer a
/// tool asks for (a folder's 5000 entries, a terminal's screen). A value may take tens of times
/// its text in memory (an answer's `_meta` is an open object).
const VALUES_MOST: usize = 1 << 18;

/// An answer, its result still text.
#[derive(Deserialize)]
pub(crate) struct Answer<'l> {
    id: Option<u64>,
    #[serde(borrow)]
    method: Option<&'l RawValue>,
    #[serde(borrow)]
    error: Option<&'l RawValue>,
    #[serde(borrow)]
    result: Option<&'l RawValue>,
}

/// A JSON-RPC error object, as far as it is told on.
#[derive(Deserialize, Default)]
struct Refusal<'l> {
    code: Option<i64>,
    message: Option<String>,
    #[serde(borrow)]
    data: Option<&'l RawValue>,
}

/// Where an error's `data` says why, when it is an object.
#[derive(Deserialize, Default)]
struct Reasons<'l> {
    #[serde(borrow)]
    details: Option<&'l RawValue>,
    #[serde(borrow)]
    reason: Option<&'l RawValue>,
}

impl Refusal<'_> {
    /// Its message, then what its `data` adds in words. The message of the machine's own failure
    /// is only "Internal error", and why (a full disk, a folder that may not be written) is its
    /// `data.details`; a refusal of the params says why in `data.reason`, or in `data` itself.
    fn words(&self) -> String {
        let message = self.message.as_deref().unwrap_or("request refused");
        let more = self.data.and_then(|data| {
            let reasons: Reasons<'_> = serde_json::from_str(data.get()).unwrap_or_default();
            let said = reasons.details.or(reasons.reason).unwrap_or(data);
            serde_json::from_str::<String>(said.get()).ok()
        });
        match more {
            Some(more) if !message.contains(&more) => format!("{message}: {more}"),
            Some(_) | None => message.to_owned(),
        }
    }
}

/// The answer in `line` and the request it is to; none for a request, a notification or no JSON.
pub(crate) fn read(line: &str) -> Option<(u64, Answer<'_>)> {
    let answer: Answer<'_> = serde_json::from_str(line).ok()?;
    let id = answer.id.filter(|_| answer.method.is_none())?;
    Some((id, answer))
}

impl Answer<'_> {
    /// The result's own text, or the error the computer answered.
    pub(crate) fn taken(self) -> Result<Box<RawValue>, RpcCallError> {
        let Some(error) = self.error else {
            return Ok(self.result.unwrap_or(RawValue::NULL).to_owned());
        };
        let refusal: Refusal<'_> = serde_json::from_str(error.get()).unwrap_or_default();
        Err(RpcCallError {
            code: refusal.code,
            message: refusal.words(),
            disconnected: false,
        })
    }
}

/// `raw` read as a `T`, or why it is not one.
pub(crate) fn decode<T: DeserializeOwned>(raw: &RawValue) -> Result<T, String> {
    if values_past(raw.get(), VALUES_MOST) {
        return Err("too many values".to_owned());
    }
    serde_json::from_str(raw.get()).map_err(|error| error.to_string())
}

/// Whether the JSON text `json` holds more than about `most` values: each but the first of a list
/// or an object follows a comma, and each list or object opens once, outside any string.
fn values_past(json: &str, most: usize) -> bool {
    let (mut in_string, mut escaped) = (false, false);
    json.bytes()
        .filter(|&byte| {
            if in_string {
                in_string = escaped || byte != b'"';
                escaped = byte == b'\\' && !escaped;
                return false;
            }
            in_string = byte == b'"';
            matches!(byte, b',' | b'[' | b'{')
        })
        .nth(most)
        .is_some()
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "test code")]
mod tests {
    use serde_json::{Value, json};

    use super::{read, values_past};

    fn said(message: &str, data: &Value) -> String {
        let error = json!({ "code": -32603, "message": message, "data": data });
        let line = json!({ "jsonrpc": "2.0", "id": 1, "error": error }).to_string();
        let (_id, answer) = read(&line).unwrap();
        answer.taken().unwrap_err().message
    }

    #[test]
    fn a_failure_is_said_with_what_its_data_adds() {
        let full = "cannot write: No space left on device (os error 28)";
        assert_eq!(
            said("Internal error", &json!({ "details": full })),
            format!("Internal error: {full}")
        );
        assert_eq!(
            said(
                "Invalid params",
                &json!({ "terminalId": "t", "reason": "it ended" })
            ),
            "Invalid params: it ended"
        );
        assert_eq!(
            said("Invalid params", &json!("two contents")),
            "Invalid params: two contents"
        );
        let refused = "Invalid params: not a folder";
        for data in [
            json!(null),
            json!({ "path": "a", "kind": "not-a-folder" }),
            json!({ "details": 7 }),
            json!({ "reason": "not a folder" }),
        ] {
            assert_eq!(said(refused, &data), refused, "{data}");
        }
    }

    #[test]
    fn values_are_counted_outside_strings() {
        // The object, its comma, the list and the list's comma; what the strings hold is text.
        let json = r#"{"a,[{":"x\",\\","b":[1,2]}"#;
        assert!(values_past(json, 3));
        assert!(!values_past(json, 4));
        assert!(!values_past(r#"["a,b,c,d\",,\\"]"#, 1));
        assert!(!values_past("[1,2,3]", 3));
        assert!(values_past("[1,2,3]", 2));
    }
}
