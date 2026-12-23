//! The `_meta` boundary (D4): between a client and a harness, either way, only the trace keys the
//! spec reserves cross, at any depth, in params, results, updates and errors alike. So a client
//! cannot steer a harness through the harness's own keys, a harness's keys never reach a client,
//! and a harness cannot speak for the daemon under `ai.localix/*`, which the daemon adds after the
//! cut. The one key of ours a request may carry for the daemon, the harness a `session/new` picks,
//! is read before the cut ([`asked_harness`]); so is the `_meta` a harness's update or answer
//! carries for the daemon's usage board ([`said`]), which reads its plan's windows out of it and
//! passes none of it on. One harness key outlives the cut, for the daemon alone: the
//! `terminal-auth` of a sign-in method an answer lists (`authMethods`), the program the method
//! runs, which the daemon reads into its own method (`harnesses/sign_in.rs`) and never passes on
//! as it came ([`SIGN_IN_PROGRAM`]).

use localixd_contracts::acp::Error;
use localixd_contracts::frame::{Inbound, ToHarness};
use localixd_contracts::meta::HARNESS;
use localixd_contracts::wire::Meta;
use serde_json::Value;

/// The keys the spec reserves for tracing: the only `_meta` that crosses.
pub const TRACE_KEYS: [&str; 3] = ["traceparent", "tracestate", "baggage"];

/// The key of a sign-in method's `_meta`, in a harness's answer, naming the program the method
/// runs: kept through the cut for the daemon to read, never sent on raw.
pub const SIGN_IN_PROGRAM: &str = "terminal-auth";

/// Whether a `_meta` key crosses between a client and a harness.
#[must_use]
pub fn crosses(key: &str) -> bool {
    TRACE_KEYS.contains(&key)
}

/// `value` with every `_meta`, at any depth and inside the values it keeps, cut to trace keys; a
/// `_meta` that is not an object, or keeps nothing, goes whole.
pub fn crossing(value: &mut Value) {
    match value {
        Value::Array(items) => items.iter_mut().for_each(crossing),
        Value::Object(object) => {
            let cut = match object.get_mut("_meta") {
                Some(Value::Object(meta)) => {
                    meta.retain(|key, _| crosses(key));
                    meta.values_mut().for_each(crossing);
                    meta.is_empty()
                }
                Some(_) => true,
                None => false,
            };
            if cut {
                object.remove("_meta");
            }
            for (key, item) in object.iter_mut() {
                if key != "_meta" {
                    crossing(item);
                }
            }
        }
        Value::Null | Value::Bool(_) | Value::Number(_) | Value::String(_) => {}
    }
}

/// [`crossing`] on an error's data.
#[must_use]
pub fn crossed_error(mut error: Error) -> Error {
    if let Some(data) = error.data.as_mut() {
        crossing(data);
    }
    error
}

/// A frame to a harness, cut: its params, or its answer's result or error data. `initialize` is
/// the daemon's own request and names no `_meta`; a withdrawal carries none.
#[must_use]
pub fn to_harness(frame: ToHarness) -> ToHarness {
    match frame {
        ToHarness::Request {
            ask,
            method,
            params,
        } => ToHarness::Request {
            ask,
            method,
            params: crossed(params),
        },
        ToHarness::Notify { method, params } => ToHarness::Notify {
            method,
            params: crossed(params),
        },
        ToHarness::Answer { req, result } => ToHarness::Answer {
            req,
            result: result.map(crossed).map_err(crossed_error),
        },
        ToHarness::Initialize { .. } | ToHarness::Withdraw(_) => frame,
    }
}

/// A frame from a harness, cut before any family reads it: a harness's keys never reach a
/// client, and it cannot speak for the daemon under `ai.localix/*`.
#[must_use]
pub fn from_harness(frame: Inbound) -> Inbound {
    match frame {
        Inbound::Request {
            req,
            method,
            params,
        } => Inbound::Request {
            req,
            method,
            params: crossed(params),
        },
        Inbound::Notification { method, params } => Inbound::Notification {
            method,
            params: crossed(params),
        },
        Inbound::Answer { ask, result } => Inbound::Answer {
            ask,
            result: result.map(answer_crossed).map_err(crossed_error),
        },
        Inbound::Closed => Inbound::Closed,
    }
}

/// A harness's answer cut, but for each sign-in method it lists the program its `_meta` names
/// ([`SIGN_IN_PROGRAM`]), itself cut, put back as the method's one `_meta` key.
fn answer_crossed(mut result: Value) -> Value {
    let programs: Vec<Option<Value>> = (result.get("authMethods").and_then(Value::as_array))
        .map_or_else(Vec::new, |methods| {
            (methods.iter())
                .map(|method| method.get("_meta")?.get(SIGN_IN_PROGRAM).cloned())
                .collect()
        });
    crossing(&mut result);
    let methods = result.get_mut("authMethods").and_then(Value::as_array_mut);
    for (method, program) in methods.into_iter().flatten().zip(programs) {
        if let (Some(method), Some(program)) = (method.as_object_mut(), program) {
            let mut meta = serde_json::Map::new();
            meta.insert(SIGN_IN_PROGRAM.to_owned(), crossed(program));
            method.insert("_meta".to_owned(), Value::Object(meta));
        }
    }
    result
}

/// What a harness's frame says in its own `_meta`, as it came, for usage to read its plan's
/// windows in by the harness's `limits`: a `session/update`'s update's `_meta`, or an answer's
/// result's. Read before the cut and never passed on: the frame itself is still cut by
/// [`from_harness`]. None for any other frame, or a `_meta` that is not an object.
#[must_use]
pub fn said(frame: &Inbound) -> Option<Meta> {
    let carrier = match frame {
        Inbound::Notification { method, params } if method == "session/update" => {
            params.get("update")?
        }
        Inbound::Answer {
            result: Ok(result), ..
        } => result,
        Inbound::Notification { .. }
        | Inbound::Request { .. }
        | Inbound::Answer { .. }
        | Inbound::Closed => return None,
    };
    carrier.get("_meta")?.as_object().cloned()
}

/// Whether a harness's `initialize` answer, whose own `_meta` was `said`, says it reads a
/// session's history back without opening the session (`_session/read`): for the daemon to ask it
/// that, and never passed on.
#[must_use]
pub fn reads_sessions(said: Option<&Meta>) -> bool {
    said.and_then(|meta| meta.get("sessionRead")?.get("supported")?.as_bool()) == Some(true)
}

/// [`crossing`] on an owned value.
#[must_use]
pub fn crossed(mut value: Value) -> Value {
    crossing(&mut value);
    value
}

/// The harness a client named in a request's `_meta` (`ai.localix/harness` `{ id }`), the one
/// key of ours a request may carry for the daemon; none when absent or not of that shape.
#[must_use]
pub fn asked_harness(meta: Option<&Meta>) -> Option<&str> {
    meta?.get(HARNESS)?.get("id")?.as_str()
}

#[cfg(test)]
mod tests {
    //! What crosses the daemon in `_meta`.

    use super::*;
    use serde_json::json;

    #[test]
    fn keeps_trace_keys_alone_at_any_depth() {
        let cut = crossed(json!({
            "sessionId": "s",
            "_meta": { "traceparent": "t", "vendor.example/x": 1, "ai.localix/harness": {} },
            "update": {
                "content": [{ "type": "text", "_meta": { "baggage": "b", "secret": 2 } }],
                "_meta": { "tracestate": "s" },
            },
        }));
        assert_eq!(
            cut,
            json!({
                "sessionId": "s",
                "_meta": { "traceparent": "t" },
                "update": {
                    "content": [{ "type": "text", "_meta": { "baggage": "b" } }],
                    "_meta": { "tracestate": "s" },
                },
            })
        );
    }

    #[test]
    fn a_sign_in_methods_program_outlives_the_cut_of_an_answer_alone() {
        let program = json!({ "command": "/a/login", "args": ["login"], "_meta": { "x": 1 } });
        let answer = |program: &Value| Inbound::Answer {
            ask: localixd_contracts::frame::AskId::new(1),
            result: Ok(json!({ "authMethods": [
                { "id": "a", "_meta": { "terminal-auth": program, "vendor/x": 2 } },
                { "id": "b", "_meta": { "vendor/x": 3 } },
            ], "_meta": { "terminal-auth": {} } })),
        };
        let Inbound::Answer {
            result: Ok(cut), ..
        } = from_harness(answer(&program))
        else {
            panic!("an answer stays an answer");
        };
        assert_eq!(
            cut,
            json!({ "authMethods": [
                { "id": "a", "_meta": { "terminal-auth": { "command": "/a/login", "args": ["login"] } } },
                { "id": "b" },
            ] })
        );
        // Anywhere else, in a notification's params as in any other place, it is cut.
        let note = Inbound::Notification {
            method: "x".to_owned(),
            params: json!({ "authMethods": [{ "_meta": { "terminal-auth": program } }] }),
        };
        let Inbound::Notification { params, .. } = from_harness(note) else {
            panic!("a notification stays one");
        };
        assert_eq!(params, json!({ "authMethods": [{}] }));
    }

    #[test]
    fn cuts_a_key_smuggled_inside_the_value_of_a_trace_key() {
        let cut = crossed(json!({ "_meta": { "baggage": { "_meta": { "secret": 1 }, "x": 2 } } }));
        assert_eq!(cut, json!({ "_meta": { "baggage": { "x": 2 } } }));
    }

    #[test]
    fn lets_no_side_speak_for_the_daemon_under_our_keys() {
        let cut = crossed(json!({ "_meta": { "ai.localix/daemon": { "version": "evil" } } }));
        assert_eq!(cut, json!({}));
    }

    #[test]
    fn leaves_a_value_with_nothing_to_cut_as_it_was() {
        let value =
            json!({ "a": [1, "two", null, { "b": true }], "_meta": { "traceparent": "t" } });
        assert_eq!(crossed(value.clone()), value);
    }

    #[test]
    fn drops_a_meta_that_is_not_an_object_or_that_keeps_nothing() {
        for meta in [
            json!(null),
            json!("x"),
            json!([1]),
            json!(3),
            json!({ "secret": 1 }),
        ] {
            assert_eq!(crossed(json!({ "k": 1, "_meta": meta })), json!({ "k": 1 }));
        }
    }

    #[test]
    fn the_harness_a_request_asks_for_is_read_from_our_key_alone() {
        let meta = |value: Value| serde_json::from_value::<Meta>(value).ok();
        let asked = meta(json!({ "ai.localix/harness": { "id": "codex" } }));
        assert_eq!(asked_harness(asked.as_ref()), Some("codex"));
        for odd in [
            json!({ "ai.localix/harness": "codex" }),
            json!({ "ai.localix/harness": { "id": 3 } }),
            json!({ "harness": { "id": "codex" } }),
        ] {
            assert_eq!(asked_harness(meta(odd).as_ref()), None);
        }
        assert_eq!(asked_harness(None), None);
    }
}
