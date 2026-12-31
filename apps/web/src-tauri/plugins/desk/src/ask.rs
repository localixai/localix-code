//! What a system's strategy answers a question with ([`Desk::ask`](crate::Desk::ask)), as the page takes it: read whole, and
//! for a look put into the words every system shares. Swift tells what macOS calls a control, and this what [`Part`] it is.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{Frame, Part, part};

/// The most controls a place is told by.
const PATH: usize = 12;

/// What was answered to `what`: JSON, or why there is none, in words.
pub(crate) fn answer(what: &str, told: Result<Vec<u8>, String>) -> Result<Value, String> {
    let bytes = told.map_err(|why| match why.as_str() {
        "" => "the app could not be asked".to_owned(),
        _ => why,
    })?;
    let read = if matches!(what, "look" | "again" | "where" | "go") {
        // Looked at again there may be nothing new to tell.
        serde_json::from_slice::<Option<Looked>>(&bytes)
            .and_then(|looked| serde_json::to_value(looked.map(Look::from)))
    } else {
        serde_json::from_slice(&bytes)
    };
    // What was in it is somebody's, and is not told.
    read.map_err(|_| "the answer cannot be read".to_owned())
}

/// As the strategy tells it; what is not told is none.
#[derive(Deserialize)]
struct Looked {
    /// The window's own name while it stands.
    window: String,
    spot: Spot<Told>,
    text: String,
    place: Option<Frame>,
    #[serde(default)]
    late: bool,
}

/// As the page has it: `spot` is its `Spot` (`packages/ui/src/spot/spot.ts`).
#[derive(Serialize)]
struct Look {
    window: String,
    spot: Spot<Control>,
    text: String,
    place: Option<Frame>,
    /// The app is told of by its name alone, and `again` has the rest once it has told of itself.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    late: bool,
}

#[derive(Deserialize, Serialize)]
struct Spot<C> {
    app: App,
    window: Window,
    path: Vec<C>,
    chosen: Chosen,
    fields: u32,
}

#[derive(Deserialize, Serialize)]
struct App {
    id: String,
    name: String,
}

#[derive(Deserialize, Serialize)]
struct Window {
    title: String,
    file: Option<String>,
    address: Option<String>,
}

#[derive(Deserialize, Serialize)]
struct Chosen {
    text: String,
    editable: bool,
    files: Vec<String>,
    rows: u32,
}

#[derive(Deserialize)]
struct Told {
    role: String,
    subrole: Option<String>,
    name: String,
    value: Option<String>,
    can: Vec<Can>,
}

#[derive(Serialize)]
struct Control {
    part: Part,
    name: String,
    value: Option<String>,
    can: Vec<Can>,
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Can {
    Write,
    Press,
    Step,
    Choose,
    Unfold,
}

impl From<Told> for Control {
    fn from(told: Told) -> Self {
        let part = part(&told.role, told.subrole.as_deref());
        Self {
            part,
            name: told.name,
            // Swift asks for none; said here too, since nothing else may tell one.
            value: told.value.filter(|_| part != Part::Secret),
            can: told.can,
        }
    }
}

impl From<Looked> for Look {
    fn from(looked: Looked) -> Self {
        let Looked {
            window: stands,
            spot,
            text,
            place,
            late,
        } = looked;
        // A group with no name says nothing of the place, but for the one in focus.
        let path = (spot.path.into_iter().map(Control::from).enumerate())
            .filter(|(at, control)| {
                *at == 0 || control.part != Part::Group || !control.name.is_empty()
            })
            .map(|(_, control)| control)
            .take(PATH)
            .collect();
        let Spot {
            app,
            window,
            chosen,
            fields,
            ..
        } = spot;
        Self {
            window: stands,
            spot: Spot {
                app,
                window,
                path,
                chosen,
                fields,
            },
            text,
            place,
            late,
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::{PATH, answer};

    fn control(role: &str, subrole: Option<&str>, name: &str, value: Option<&str>) -> Value {
        json!({"role": role, "subrole": subrole, "name": name, "value": value, "can": ["write", "press"]})
    }

    fn look(path: &[Value]) -> Option<Value> {
        let told = json!({
            "window": "7",
            "spot": {
                "app": {"id": "com.apple.mail", "name": "Mail"},
                // Swift leaves out what is none.
                "window": {"title": "New Message"},
                "path": path,
                "chosen": {"text": "", "editable": true, "files": [], "rows": 0},
                "fields": 3,
            },
            "text": "helo",
        });
        answer("look", Ok(told.to_string().into_bytes())).ok()
    }

    #[test]
    fn an_app_that_has_not_told_of_itself_is_said_to_be_late() {
        let early = json!({
            "window": "", "text": "", "late": true,
            "spot": {
                "app": {"id": "a", "name": "A"}, "window": {"title": ""}, "path": [], "fields": 0,
                "chosen": {"text": "", "editable": false, "files": [], "rows": 0},
            },
        });
        let told = answer("look", Ok(early.to_string().into_bytes())).unwrap_or_default();
        assert_eq!(told["late"], true);
        assert_eq!(
            look(&[]).unwrap_or_default().get("late"),
            None,
            "else nothing is said of it"
        );
    }

    #[test]
    fn a_place_is_told_as_the_page_has_it() {
        for what in ["where", "go"] {
            let told = json!({
                "window": "7",
                "spot": {
                    "app": {"id": "a", "name": "A"}, "window": {"title": ""}, "path": [], "fields": 0,
                    "chosen": {"text": "", "editable": false, "files": [], "rows": 0},
                },
                "text": "",
            });
            let look = answer(what, Ok(told.to_string().into_bytes())).unwrap_or_default();
            assert_eq!(look.get("place"), Some(&Value::Null), "{what}");
        }
        let text = control("AXTextArea", None, "Message", Some("helo"));
        assert_eq!(
            look(&[text]),
            Some(json!({
                "window": "7",
                "spot": {
                    "app": {"id": "com.apple.mail", "name": "Mail"},
                    "window": {"title": "New Message", "file": null, "address": null},
                    "path": [{"part": "text", "name": "Message", "value": "helo", "can": ["write", "press"]}],
                    "chosen": {"text": "", "editable": true, "files": [], "rows": 0},
                    "fields": 3,
                },
                "text": "helo",
                "place": null,
            }))
        );
    }

    #[test]
    fn what_a_secret_holds_is_never_told() {
        let secret = control(
            "AXTextField",
            Some("AXSecureTextField"),
            "Password",
            Some("hunter2"),
        );
        let told = look(&[secret]).unwrap_or_default();
        assert_eq!(told["spot"]["path"][0]["part"], json!("secret"));
        assert_eq!(told["spot"]["path"][0]["value"], Value::Null);
    }

    #[test]
    fn groups_with_no_name_are_left_out_but_for_the_one_in_focus() {
        let nobody = || control("AXGroup", None, "", None);
        let form = control("AXGroup", Some("AXLandmarkForm"), "", None);
        let page = control("AXWebArea", None, "Sign up", None);
        let told = look(&[nobody(), nobody(), form, nobody(), page]).unwrap_or_default();
        let parts: Vec<_> = (told["spot"]["path"].as_array().into_iter().flatten())
            .map(|control| &control["part"])
            .collect();
        assert_eq!(parts, [&json!("group"), &json!("form"), &json!("page")]);
        let many = vec![control("AXRow", None, "a", None); PATH + 3];
        let told = look(&many).unwrap_or_default();
        assert_eq!(told["spot"]["path"].as_array().map(Vec::len), Some(PATH));
    }

    #[test]
    fn another_answer_is_handed_on_and_a_refusal_is_its_words() {
        let told = answer("scroll", Ok(br#"{"moved":true}"#.to_vec()));
        assert_eq!(told, Ok(json!({"moved": true})));
        let why = "the window is no longer open".to_owned();
        assert_eq!(answer("around", Err(why.clone())), Err(why));
        assert!(answer("around", Err(String::new())).is_err_and(|why| !why.is_empty()));
        assert_eq!(
            answer("around", Ok(b"my secret".to_vec())),
            Err("the answer cannot be read".to_owned())
        );
    }
}
