//! The buttons on a notice of the system's (`WaitingNotice.answers`): Allow and Deny on what an
//! agent may do, each choice of a question it asks, Reply with a field of its own on either that
//! takes words and on a finished chat. The system draws a notice's buttons by its category, so
//! each set of buttons on the list is a category, told before its notice is posted. All but Deny
//! ask for the Mac to be unlocked first: each makes an agent act; Deny only stops one. A press
//! goes to the page as `notice-answer`, with the window left where it is.

use std::collections::BTreeSet;

use objc2::rc::Retained;
use objc2_foundation::{NSArray, NSSet, NSString};
use objc2_user_notifications::{
    UNNotificationAction, UNNotificationActionOptions, UNNotificationCategory,
    UNNotificationCategoryOptions, UNTextInputNotificationAction, UNUserNotificationCenter,
};
use serde::{Deserialize, Serialize};

const REFUSE: &str = "refuse";
const REPLY: &str = "reply";
const PICK: &str = "pick";
/// Before a choice's value in its button's identifier.
const PICKED: &str = "pick:";

/// One choice of a question, as the page tells it (`NoticePick`).
#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub(super) struct Pick {
    pub(super) value: String,
    pub(super) label: String,
}

/// One button: its identifier, by which its press is read, and its words.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
struct Button {
    id: String,
    label: String,
}

/// The buttons of one notice, in the order the system draws them.
#[derive(Debug, Clone, Default, PartialEq, Eq, PartialOrd, Ord)]
pub(super) struct Buttons(Vec<Button>);

impl Buttons {
    /// The buttons for `answers`, a question's choices among them; an answer the app does not know
    /// has none.
    pub(super) fn of(answers: &[String], picks: &[Pick]) -> Self {
        let plain = |id: &str, label: &str| {
            vec![Button {
                id: id.to_owned(),
                label: label.to_owned(),
            }]
        };
        let buttons = answers.iter().flat_map(|answer| match answer.as_str() {
            "allow" => plain("allow", "Allow"),
            REFUSE => plain(REFUSE, "Deny"),
            REPLY => plain(REPLY, "Reply"),
            PICK => picks
                .iter()
                .map(|pick| Button {
                    id: format!("{PICKED}{}", pick.value),
                    label: pick.label.clone(),
                })
                .collect(),
            _ => vec![],
        });
        Self(buttons.collect())
    }

    /// The category these buttons are told under; none for a notice with no button.
    pub(super) fn category(&self) -> Option<String> {
        let named: Vec<String> = (self.0.iter())
            .map(|each| format!("{}={}", each.id, each.label))
            .collect();
        (!named.is_empty()).then(|| format!("answers:{}", named.join("\n")))
    }
}

/// An answer given on a notice, as the page hears it (`NoticePress`).
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub(super) struct Answered {
    pub(super) key: String,
    pub(super) answer: String,
    pub(super) ask: Option<String>,
    pub(super) text: Option<String>,
}

/// The answer button `action` gives, with the choice it picks; none for the system's own, a press
/// on the notice itself.
pub(super) fn answer(action: &str) -> Option<(String, Option<String>)> {
    if let Some(value) = action.strip_prefix(PICKED) {
        return Some((PICK.to_owned(), Some(value.to_owned())));
    }
    matches!(action, "allow" | REFUSE | REPLY).then(|| (action.to_owned(), None))
}

fn drawn(button: &Button) -> Retained<UNNotificationAction> {
    let id = NSString::from_str(&button.id);
    let label = NSString::from_str(&button.label);
    if button.id == REPLY {
        let field = UNTextInputNotificationAction::actionWithIdentifier_title_options_textInputButtonTitle_textInputPlaceholder(
            &id,
            &label,
            UNNotificationActionOptions::AuthenticationRequired,
            &NSString::from_str("Send"),
            &NSString::from_str("Message the agent"),
        );
        return Retained::into_super(field);
    }
    let options = match button.id.as_str() {
        REFUSE => UNNotificationActionOptions::empty(),
        _ => UNNotificationActionOptions::AuthenticationRequired,
    };
    UNNotificationAction::actionWithIdentifier_title_options(&id, &label, options)
}

/// Tells the system the buttons of every notice on the list: what is told takes the place of what
/// was, so a notice still on the screen keeps its own.
pub(super) fn tell<'a>(
    center: &UNUserNotificationCenter,
    listed: impl Iterator<Item = &'a Buttons>,
) {
    let sets: BTreeSet<&Buttons> = listed.collect();
    let categories: Vec<Retained<UNNotificationCategory>> = (sets.into_iter())
        .filter_map(|buttons| {
            let actions: Vec<_> = buttons.0.iter().map(drawn).collect();
            Some(
                UNNotificationCategory::categoryWithIdentifier_actions_intentIdentifiers_options(
                    &NSString::from_str(&buttons.category()?),
                    &NSArray::from_retained_slice(&actions),
                    &NSArray::new(),
                    UNNotificationCategoryOptions::empty(),
                ),
            )
        })
        .collect();
    center.setNotificationCategories(&NSSet::from_retained_slice(&categories));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn of(answers: &[&str], picks: &[(&str, &str)]) -> Buttons {
        let answers: Vec<String> = answers.iter().map(|each| (*each).to_owned()).collect();
        let picks: Vec<Pick> = (picks.iter())
            .map(|(value, label)| Pick {
                value: (*value).to_owned(),
                label: (*label).to_owned(),
            })
            .collect();
        Buttons::of(&answers, &picks)
    }

    fn labels(buttons: &Buttons) -> Vec<&str> {
        buttons.0.iter().map(|each| each.label.as_str()).collect()
    }

    #[test]
    fn each_answer_the_page_offers_has_its_button() {
        assert_eq!(labels(&of(&["allow", "refuse"], &[])), ["Allow", "Deny"]);
        assert_eq!(labels(&of(&["reply"], &[])), ["Reply"]);
        let asked = of(&["pick", "reply"], &[("a", "On the Mac"), ("b", "Nowhere")]);
        assert_eq!(labels(&asked), ["On the Mac", "Nowhere", "Reply"]);
    }

    #[test]
    fn a_notice_with_no_button_has_no_category_and_two_questions_never_share_one() {
        assert_eq!(of(&[], &[]).category(), None);
        assert_eq!(of(&["later"], &[]).category(), None);
        let one = of(&["pick"], &[("1", "Yes")]);
        assert_ne!(one.category(), of(&["pick"], &[("1", "No")]).category());
    }

    #[test]
    fn a_choice_pressed_is_told_by_its_value_and_the_notice_itself_is_no_answer() {
        assert_eq!(
            answer("pick:On the Mac"),
            Some(("pick".to_owned(), Some("On the Mac".to_owned())))
        );
        assert_eq!(answer("reply"), Some(("reply".to_owned(), None)));
        assert_eq!(
            answer("com.apple.UNNotificationDefaultActionIdentifier"),
            None
        );
    }
}
