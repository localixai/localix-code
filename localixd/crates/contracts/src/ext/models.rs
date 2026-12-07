//! The models a person starred: one list kept by the daemon, so every client of the machine
//! (the app, an editor, a phone, a browser) shows the same favourites (D5).
//!
//! A value is a model option's value as a harness's picker offers it, kept as it came: the
//! daemon never reads one (D1), it only keeps which are starred and in what order.

use serde::{Deserialize, Serialize};

use crate::wire::{Meta, chars_within, present, text};

/// The most models a person may star. The daemon keeps every one for good and tells the whole
/// list at each change, so the list is bounded (S6), and a star past it is refused, never
/// dropped: a person's star never goes without their word.
pub const FAVORITES_MAX: usize = 200;

/// The longest a model's value is.
const VALUE_MAX: usize = 256;

fn model_value(text: &str) -> Option<&str> {
    chars_within(text, 1, VALUE_MAX).then_some(text)
}

text!(
    /// A model option's value as the picker offers it, 1 to 256 characters, kept as given.
    ModelValue,
    "a model value",
    model_value
);

/// `_ai.localix/models/favorites`'s and `_ai.localix/models/favorite`'s result: the starred
/// models after the call, in the order they were starred.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ModelsFavoritesResult {
    /// The starred models' values, the first starred first.
    pub favorites: Vec<ModelValue>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/models/favorite`'s params: star a model, or take its star away.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ModelsFavoriteParams {
    /// The model's value.
    pub value: ModelValue,
    /// Whether it is starred after the call.
    pub on: bool,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/models/favorites_changed`: the starred models after a change.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct ModelsFavoritesChanged {
    /// The starred models' values, the first starred first.
    pub favorites: Vec<ModelValue>,
}

crate::wire::objects!(
    ModelsFavoritesResult,
    ModelsFavoriteParams,
    ModelsFavoritesChanged,
);
