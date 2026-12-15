//! This app's device on a server of the phone: made with a token and the owner's profile, since
//! the server is the person's own, and allowed a shell, which no profile grants (a terminal is
//! named for a device by the daemon's rule). What localixd prints is read back here; the token is
//! never told to a step, a log or the page. Pure text in, text out; the runner runs.

/// This app's device: a token, with the owner's profile.
pub const ADD_DEVICE: &str = "localixd devices add 'Localix Code' --token --profile owner";

/// The token `ADD_DEVICE` printed: the line after the one that says it is shown.
pub fn token_of(said: &str) -> Option<String> {
    let mut lines = said.lines();
    lines.find(|line| line.contains("shown only now"))?;
    let token = lines.next()?.trim();
    (!token.is_empty() && !token.contains(char::is_whitespace)).then(|| token.to_owned())
}

/// The id `ADD_DEVICE` printed (`added <id> with profile …`), when it has the daemon's form of a
/// device id: `[a-z0-9]`, then up to 63 of `[a-z0-9_-]`. Nothing else is ever put in a command.
pub fn device_of(said: &str) -> Option<String> {
    said.lines()
        .find_map(|line| line.trim().strip_prefix("added ")?.split(' ').next())
        .filter(|id| is_device_id(id))
        .map(str::to_owned)
}

/// The line that lets device `id` open a shell, for an id of the daemon's form only.
pub fn allow_shell(id: &str) -> Option<String> {
    is_device_id(id).then(|| format!("localixd devices allow {id} terminals.shell"))
}

fn is_device_id(id: &str) -> bool {
    let lower_digit = |byte: &u8| byte.is_ascii_lowercase() || byte.is_ascii_digit();
    let Some((first, rest)) = id.as_bytes().split_first() else {
        return false;
    };
    lower_digit(first)
        && rest.len() <= 63
        && rest
            .iter()
            .all(|byte| lower_digit(byte) || *byte == b'_' || *byte == b'-')
}

#[cfg(test)]
#[path = "access_tests.rs"]
mod tests;
