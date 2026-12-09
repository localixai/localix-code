//! [`Tools`] on Windows: git is the one the `PATH` finds, as the person runs it.

use std::collections::BTreeMap;
use std::ffi::OsString;

use super::Windows;
use crate::tools::Tools;

impl Tools for Windows {
    fn git(_env: &BTreeMap<String, String>) -> OsString {
        OsString::from("git")
    }
}
