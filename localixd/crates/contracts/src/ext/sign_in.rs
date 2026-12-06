//! How a harness signs in, as a client reads it in the harness's detail
//! (`_ai.localix/harnesses/list`): each method the harness's own `initialize` advertised, by its
//! id, name and kind. A client signs the harness in with ACP's `auth/login`, naming the harness in
//! `_meta["ai.localix/harness"]`; the daemon passes the call through and keeps no credential (S8).
//! A `terminal` method is not passed to `auth/login` (ACP: the client runs the agent's program
//! for it): a client opens it as a terminal the daemon keeps (`_ai.localix/terminals/open` with
//! source `signIn`, the harness and the method's id), so it never learns the program's argv or
//! environment.

use serde::{Deserialize, Serialize};

use crate::wire::{Open, Variant, present};

/// How a sign-in method is carried out.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AuthMethodKind {
    /// The harness signs the person in itself when asked (`auth/login`): a browser it opens,
    /// a code it prints, or a link and a form it asks the client for, tied to that request.
    Agent,
    /// The person signs in in a terminal running the harness's program: a client opens it with
    /// `_ai.localix/terminals/open`, source `signIn`, the harness and the method's id.
    Terminal,
    /// Another kind the harness names, which a client may not know how to carry out.
    Other,
}

impl Variant for AuthMethodKind {}

/// One way a harness signs in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct HarnessAuthMethod {
    /// The method's id, as `auth/login` names it.
    pub id: String,
    /// Its name, to show.
    pub name: String,
    /// What it does, when the harness says.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub description: Option<String>,
    /// How it is carried out.
    pub kind: Open<AuthMethodKind>,
}

crate::wire::objects!(HarnessAuthMethod);
