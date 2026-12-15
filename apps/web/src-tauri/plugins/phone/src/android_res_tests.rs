//! The Kotlin side's XML (manifests, resources) parses as Android's resource step reads it: a
//! comment holding a double hyphen stops the release build, where the debug build never reads
//! the release folder.

use std::fs;
use std::io;
use std::path::Path;

/// Every `.xml` file under `dir`, its path and text.
fn xml_files(dir: &Path, found: &mut Vec<(String, String)>) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_dir() {
            if path.file_name().is_some_and(|name| name == "build") {
                continue;
            }
            xml_files(&path, found)?;
        } else if path.extension().is_some_and(|ext| ext == "xml") {
            found.push((path.display().to_string(), fs::read_to_string(&path)?));
        }
    }
    Ok(())
}

#[test]
fn no_xml_comment_holds_a_double_hyphen() -> io::Result<()> {
    let mut found = Vec::new();
    xml_files(
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("android/src"),
        &mut found,
    )?;
    assert!(!found.is_empty());
    for (path, text) in found {
        let mut rest = text.as_str();
        while let Some(start) = rest.find("<!--") {
            let after = &rest[start + 4..];
            let end = after.find("-->").unwrap_or(after.len());
            assert!(!after[..end].contains("--"), "{path}: a comment holds `--`");
            rest = &after[end..];
        }
    }
    Ok(())
}
