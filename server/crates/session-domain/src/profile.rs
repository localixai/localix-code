//! The profile a session keeps, as UserInfo last said it (docs/SESSION.md, "What the page asks"):
//! a name, an email only when verified, the login (`preferred_username`), and a picture only at an
//! `https://` address. Each part may be missing.

use alloc::string::String;

/// The profile shown to the page.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Profile {
    /// `name`.
    pub name: Option<String>,
    /// `email`, only when `email_verified` is true.
    pub email: Option<String>,
    /// `preferred_username`.
    pub login: Option<String>,
    /// `picture`, only an `https://` address.
    pub picture: Option<String>,
}

impl Profile {
    /// The profile of UserInfo's raw members.
    #[must_use]
    pub fn from_userinfo(
        name: Option<String>,
        email: Option<String>,
        verified: bool,
        login: Option<String>,
        picture: Option<String>,
    ) -> Self {
        let text = |v: Option<String>| v.filter(|s| !s.is_empty());
        Self {
            name: text(name),
            email: text(email).filter(|_| verified),
            login: text(login),
            picture: text(picture).filter(|p| p.starts_with("https://") && p.len() > 8),
        }
    }
}

#[cfg(test)]
#[path = "profile_tests.rs"]
mod tests;
