//! What a small shell shim runs: the absolute paths through a `node_modules` folder it names,
//! `$basedir` resolved. Matched as this expression matches them, by hand
//! (`` (?:\$basedir|\$\{basedir\})?\/[^\s"'`:;=()]*\/node_modules\/[^\s"'`:;=()]+ ``, global).

const NODE_MODULES: &str = "/node_modules/";
const PREFIXES: [&str; 2] = ["${basedir}", "$basedir"];

/// JavaScript's `\s`.
const fn js_space(c: char) -> bool {
    matches!(
        c,
        '\t' | '\n' | '\u{0b}' | '\u{0c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'
            ..='\u{200a}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202f}'
                | '\u{205f}'
                | '\u{3000}'
                | '\u{feff}'
    )
}

/// A character a shim's path may hold: not a space, a quote, a backquote, `:`, `;`, `=`, `(` or
/// `)`.
const fn path_char(c: char) -> bool {
    !js_space(c) && !matches!(c, '"' | '\'' | '`' | ':' | ';' | '=' | '(' | ')')
}

/// Where the run of path characters that starts at byte `from` ends.
fn run_end(text: &str, from: usize) -> usize {
    text.get(from..)
        .and_then(|rest| rest.char_indices().find(|(_, c)| !path_char(*c)))
        .map_or(text.len(), |(at, _)| from + at)
}

/// The match that starts at byte `at`, when one does: its end. The slash after the prefix opens
/// a run of path characters, which must hold `/node_modules/` after that slash with a character
/// after it; greedy, the match is the whole run.
fn match_at(text: &str, at: usize) -> Option<usize> {
    let rest = text.get(at..)?;
    let slash = PREFIXES
        .iter()
        .find(|prefix| {
            rest.strip_prefix(**prefix)
                .is_some_and(|after| after.starts_with('/'))
        })
        .map_or(at, |prefix| at + prefix.len());
    if !text.get(slash..)?.starts_with('/') {
        return None;
    }
    let end = run_end(text, slash + 1);
    let run = text.get(slash + 1..end)?;
    let found = run
        .match_indices(NODE_MODULES)
        .any(|(index, _)| index + NODE_MODULES.len() < run.len());
    found.then_some(end)
}

/// Every path a shim names through `node_modules`, in order, its `$basedir` (or `${basedir}`)
/// replaced by `dir`; only absolute ones are kept.
#[must_use]
pub fn shim_paths(text: &str, dir: &str) -> Vec<String> {
    let mut paths = Vec::new();
    let mut at = 0;
    while at < text.len() {
        if let Some(end) = match_at(text, at) {
            let found = text.get(at..end).unwrap_or_default();
            let named = PREFIXES
                .iter()
                .find_map(|prefix| found.strip_prefix(prefix))
                .map_or_else(|| found.to_owned(), |after| format!("{dir}{after}"));
            if named.starts_with('/') {
                paths.push(named);
            }
            at = end;
        } else {
            at = text
                .get(at..)
                .and_then(|rest| rest.chars().next())
                .map_or(text.len(), |c| at + c.len_utf8());
        }
    }
    paths
}

/// Where a batch shim's folder is named: npm's (`%dp0%`, set from `%~dp0`) and the older form.
const BATCH_FOLDERS: [&str; 2] = ["%dp0%\\", "%~dp0\\"];

/// Every path a Windows batch shim (npm's `cmd-shim`) names through `node_modules`, in order: a
/// quoted word that starts at the shim's folder, written with `/` from `dir` on (as detection
/// writes a Windows path).
#[must_use]
pub(crate) fn batch_shim_paths(text: &str, dir: &str) -> Vec<String> {
    let dir = dir.trim_end_matches('/');
    text.split('"')
        .skip(1)
        .step_by(2)
        .filter_map(|word| {
            let rest = BATCH_FOLDERS
                .iter()
                .find_map(|folder| word.strip_prefix(folder))?;
            let rest = rest.replace('\\', "/");
            let through = rest.match_indices("node_modules/").any(|(at, _)| {
                (at == 0 || rest.get(at - 1..at) == Some("/")) && at + 13 < rest.len()
            });
            through.then(|| format!("{dir}/{rest}"))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{batch_shim_paths, shim_paths};

    #[test]
    fn finds_the_package_file_npms_batch_shim_names() {
        let shim = "@ECHO off\r\nSET dp0=%~dp0\r\nIF EXIST \"%dp0%\\node.exe\" (\r\n) \
                    endLocal & \"%_prog%\"  \"%dp0%\\node_modules\\@a\\b\\cli.js\" %*\r\n";
        assert_eq!(
            batch_shim_paths(shim, "C:/npm"),
            vec!["C:/npm/node_modules/@a/b/cli.js"]
        );
        let old = "@\"%~dp0\\node_modules\\x\\bin\\x.exe\"   %*";
        assert_eq!(
            batch_shim_paths(old, "C:/npm/"),
            vec!["C:/npm/node_modules/x/bin/x.exe"]
        );
        assert_eq!(
            batch_shim_paths("\"%dp0%\\node.exe\" \"C:\\x\\node_modules\\y\"", "C:/n"),
            Vec::<String>::new()
        );
    }

    #[test]
    fn finds_the_package_files_a_pnpm_shim_names() {
        let store = "/home/me/pnpm/global/5/.pnpm/@example+agent@1.2.3/node_modules/@example/agent";
        let shim = format!(
            "#!/bin/sh\nexport NODE_PATH=\"{store}/bin/node_modules:{store}/node_modules\"\n\
             exec node \"$basedir/global/5/.pnpm/@example+agent@1.2.3/node_modules/@example/agent/bin/run.js\" \"$@\"\n"
        );
        let paths = shim_paths(&shim, "/home/me/pnpm");
        assert_eq!(
            paths,
            vec![
                format!("{store}/bin/node_modules"),
                format!("{store}/node_modules"),
                format!("{store}/bin/run.js"),
            ]
        );
    }

    #[test]
    fn a_node_modules_with_nothing_after_it_is_no_path() {
        assert_eq!(
            shim_paths("x /a/node_modules/ y", "/d"),
            Vec::<String>::new()
        );
        assert_eq!(
            shim_paths("${basedir}/lib/node_modules/x", "/d"),
            vec!["/d/lib/node_modules/x"]
        );
        assert_eq!(
            shim_paths("${basedir}/node_modules/x", "/d"),
            Vec::<String>::new()
        );
        assert_eq!(shim_paths("/node_modules/x", "/d"), Vec::<String>::new());
    }
}
