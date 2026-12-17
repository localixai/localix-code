//! Starting the Sentry client: no variable makes no client, and a value that is not a DSN is
//! refused, naming the variable.

use super::start;

#[test]
fn no_variable_or_an_empty_one_makes_no_client() {
    assert!(start(None).ok().flatten().is_none());
    assert!(start(Some("  ".into())).ok().flatten().is_none());
}

#[test]
fn a_value_that_is_not_a_dsn_is_refused() {
    let Err(refused) = start(Some("not a dsn".into())) else {
        panic!("a value that is not a DSN made a client");
    };
    let message = refused.to_string();
    assert!(message.contains("SESSION_SENTRY_DSN"), "{message}");
}
