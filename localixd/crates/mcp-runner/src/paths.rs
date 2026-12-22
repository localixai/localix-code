//! Paths as the target computer writes them (AGENTS.md R6: the system is data, its
//! [`PathFlavor`]): what an agent typed resolved to an absolute path, an absolute one cut into its
//! folder and name, shown relative to the working directory, and a project found by a path.

use localixd_contracts::access::PathFlavor;
use localixd_contracts::ext::projects::Project;

/// `name` in `dir`, joined with the system's separator.
pub(crate) fn join(paths: PathFlavor, dir: &str, name: &str) -> String {
    let (separator, ends): (char, &[char]) = match paths {
        PathFlavor::Posix => ('/', &['/']),
        PathFlavor::Windows => ('\\', &['/', '\\']),
    };
    format!("{}{separator}{name}", dir.trim_end_matches(ends))
}

/// Resolves a path an agent gave against `base` (the active working directory) and `home`:
/// `~` and `~/sub` expand against `home`, an absolute path stands alone, and a relative one
/// resolves against `base` (falling back to `home`). `.` and `..` are walked without touching the
/// filesystem.
///
/// # Errors
/// When `raw` is empty or contains NUL, when a relative or `~` path lacks the folder it needs, or
/// when a Windows path starts at a drive's current folder or at no drive (`C:a`, `\a`).
pub(crate) fn resolve(
    paths: PathFlavor,
    raw: &str,
    base: Option<&str>,
    home: Option<&str>,
) -> Result<String, String> {
    if raw.is_empty() {
        return Err("path must not be empty".to_owned());
    }
    if raw.contains('\0') {
        return Err("path must not contain NUL bytes".to_owned());
    }
    let home = home.filter(|dir| !dir.is_empty());
    let joined = if let Some(rest) = under_home(paths, raw) {
        let home = home.ok_or_else(|| {
            "the computer did not report a home directory: pass an absolute path".to_owned()
        })?;
        join(paths, home, rest)
    } else if paths.is_absolute(raw) {
        raw.to_owned()
    } else if half_absolute(paths, raw) {
        return Err(format!(
            "`{raw}` is not an absolute path on this computer: start it with a drive (`C:\\`) or \
             a share (`\\\\server\\share`)"
        ));
    } else {
        let root = base.filter(|dir| !dir.is_empty()).or(home).ok_or_else(|| {
            "no active working directory or home directory: call `workspace(action=\"use\")` or \
             pass an absolute path"
                .to_owned()
        })?;
        join(paths, root, raw)
    };
    paths
        .normal(&joined)
        .ok_or_else(|| format!("`{joined}` is not an absolute path on this computer"))
}

/// What follows `~` in a path from the home folder; none for any other path.
fn under_home(paths: PathFlavor, raw: &str) -> Option<&str> {
    let rest = raw.strip_prefix('~')?;
    if rest.is_empty() {
        return Some(rest);
    }
    match paths {
        PathFlavor::Posix => rest.strip_prefix('/'),
        PathFlavor::Windows => rest.strip_prefix(['/', '\\']),
    }
}

/// Whether a path that is not absolute starts at a root or a drive all the same (`\a`, `/a`,
/// `C:a`): Windows reads it from its current drive or folder, which a daemon has none of.
fn half_absolute(paths: PathFlavor, raw: &str) -> bool {
    let mut chars = raw.chars();
    match paths {
        PathFlavor::Posix => false,
        PathFlavor::Windows => match (chars.next(), chars.next()) {
            (Some('/' | '\\'), _) => true,
            (Some(drive), Some(':')) => drive.is_ascii_alphabetic(),
            _ => false,
        },
    }
}

/// Splits an absolute path into the folder it is in and its name; none for a root.
pub(crate) fn split_parent(paths: PathFlavor, abs: &str) -> Option<(String, String)> {
    let dir = paths.parent(abs)?;
    let normal = paths.normal(abs)?;
    let name = normal.rsplit(separators(paths)).next()?.to_owned();
    Some((dir, name))
}

const fn separators(paths: PathFlavor) -> char {
    match paths {
        PathFlavor::Posix => '/',
        PathFlavor::Windows => '\\',
    }
}

/// The names that lead from `folder` down to `abs`, both absolute; none when `abs` is not in it.
pub(crate) fn names_under(paths: PathFlavor, abs: &str, folder: &str) -> Option<Vec<String>> {
    if !paths.within(abs, folder) {
        return None;
    }
    let mut names = Vec::new();
    let mut at = abs.to_owned();
    while !paths.within(folder, &at) {
        let (parent, name) = split_parent(paths, &at)?;
        names.push(name);
        at = parent;
    }
    names.reverse();
    Some(names)
}

/// Where `abs` is in `folder`, `/`-separated as a call names an entry; none when it is `folder`
/// itself or not in it.
pub(crate) fn inside(paths: PathFlavor, abs: &str, folder: &str) -> Option<String> {
    let names = names_under(paths, abs, folder)?;
    (!names.is_empty()).then(|| names.join("/"))
}

/// The deepest folder two files are both in, and where each is in it, `/`-separated as a call
/// names an entry; none when no folder holds both.
pub(crate) fn together(paths: PathFlavor, a: &str, b: &str) -> Option<(String, [String; 2])> {
    let mut root = paths.parent(a)?;
    while !paths.within(b, &root) {
        root = paths.parent(&root)?;
    }
    let below = |abs| Some(names_under(paths, abs, &root)?.join("/"));
    let both = [below(a)?, below(b)?];
    Some((root, both))
}

/// `abs` relative to `base` when it lies inside it (`.` for `base` itself), else whole.
pub(crate) fn shown(paths: PathFlavor, abs: &str, base: Option<&str>) -> String {
    match base.and_then(|base| names_under(paths, abs, base)) {
        Some(names) if names.is_empty() => ".".to_owned(),
        Some(names) => names.join(&separators(paths).to_string()),
        None => paths.normal(abs).unwrap_or_else(|| abs.to_owned()),
    }
}

/// The folders from `repo_root` down to `cwd`, the shallowest first, when `cwd` is in it; else
/// `cwd` alone.
pub(crate) fn dir_chain(paths: PathFlavor, repo_root: Option<&str>, cwd: &str) -> Vec<String> {
    let cwd = paths.normal(cwd).unwrap_or_else(|| cwd.to_owned());
    let Some((root, names)) = repo_root
        .and_then(|root| paths.normal(root))
        .and_then(|root| names_under(paths, &cwd, &root).map(|names| (root, names)))
    else {
        return vec![cwd];
    };
    let mut chain = vec![root];
    for name in names {
        let next = chain.last().map(|dir| join(paths, dir, &name));
        chain.extend(next);
    }
    chain
}

/// Finds the project an agent named, in this order: its exact path, its exact name, its name
/// whatever the ASCII case, the end of its path.
///
/// # Errors
/// When no project matches, or several do.
pub(crate) fn match_project<'a>(
    paths: PathFlavor,
    query: &str,
    projects: &'a [Project],
) -> Result<&'a str, String> {
    let wanted = query.trim();
    if wanted.is_empty() {
        return Err("`project` must not be empty".to_owned());
    }
    let same = |path: &str| paths.within(path, wanted) && paths.within(wanted, path);
    if let Some(exact) = projects.iter().find(|p| same(p.path.as_str())) {
        return Ok(exact.path.as_str());
    }
    let slashed = |path: &str| match paths {
        PathFlavor::Posix => path.to_ascii_lowercase(),
        PathFlavor::Windows => path.to_ascii_lowercase().replace('\\', "/"),
    };
    let suffix = format!("/{}", slashed(wanted).trim_matches('/'));
    let tiers: [&dyn Fn(&Project) -> bool; 3] = [
        &|p| p.name == wanted,
        &|p| p.name.eq_ignore_ascii_case(wanted),
        &|p| slashed(p.path.as_str()).ends_with(&suffix),
    ];
    let listed = |found: &[&Project]| {
        let lines: Vec<String> = found
            .iter()
            .map(|p| format!("{} ({})", p.name, p.path.as_str()))
            .collect();
        lines.join(", ")
    };
    for tier in tiers {
        let found: Vec<&Project> = projects.iter().filter(|p| tier(p)).collect();
        match found.as_slice() {
            [] => {}
            [one] => return Ok(one.path.as_str()),
            many => {
                return Err(format!(
                    "`{wanted}` matches several projects; pass the full path: {}",
                    listed(many)
                ));
            }
        }
    }
    if projects.is_empty() {
        return Err(format!(
            "no project matches `{wanted}` (no projects are listed yet on this computer; pass \
             `path` to open a directory directly)"
        ));
    }
    Err(format!(
        "no project matches `{wanted}`; available projects: {}",
        listed(&projects.iter().collect::<Vec<_>>())
    ))
}

#[cfg(test)]
mod tests;
