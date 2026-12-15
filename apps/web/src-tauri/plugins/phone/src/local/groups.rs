//! The phone's groups, named in a server's `/etc/group`. A program in the server runs with the
//! app's own group ids (its user's, its cache's, the network's); Ubuntu's file names none of
//! them, so every shell opened said `groups: cannot find name for group ID` once for each. Each
//! id the file lacks is added as `aid_<id>`, as Android names its own. Pure text in, text out.

/// `existing` with a line for each of `gids` it does not name yet; `None` when it names them all.
pub fn with_groups(existing: &str, gids: &[u32]) -> Option<String> {
    let named: Vec<&str> = existing
        .lines()
        .filter_map(|line| line.split(':').nth(2))
        .collect();
    let mut added = String::new();
    for gid in gids {
        let id = gid.to_string();
        if !named.contains(&id.as_str()) && !added.contains(&format!(":{id}:\n")) {
            added.push_str(&format!("aid_{id}:x:{id}:\n"));
        }
    }
    if added.is_empty() {
        return None;
    }
    let mut text = existing.to_owned();
    if !text.is_empty() && !text.ends_with('\n') {
        text.push('\n');
    }
    text.push_str(&added);
    Some(text)
}

#[cfg(test)]
#[path = "groups_tests.rs"]
mod tests;
