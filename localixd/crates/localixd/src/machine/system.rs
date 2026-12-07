//! The system and the processor as Node names them (`os.platform()`, `os.arch()`), what a
//! client is told, from Rust's names for them.

/// The system as Node's `os.platform()` names it, from Rust's name for it.
#[must_use]
pub fn node_os(rust: &str) -> &str {
    match rust {
        "macos" => "darwin",
        "windows" => "win32",
        "illumos" | "solaris" => "sunos",
        other => other,
    }
}

/// The processor's architecture as Node's `os.arch()` names it, from Rust's name for it.
#[must_use]
pub fn node_arch(rust: &str) -> &str {
    match rust {
        "aarch64" => "arm64",
        "x86_64" => "x64",
        "x86" => "ia32",
        "powerpc64" => "ppc64",
        "loongarch64" => "loong64",
        other => other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rust_names_become_nodes() {
        assert_eq!(node_os("macos"), "darwin");
        assert_eq!(node_os("linux"), "linux");
        assert_eq!(node_arch("aarch64"), "arm64");
        assert_eq!(node_arch("x86_64"), "x64");
        assert_eq!(node_arch("riscv64"), "riscv64");
    }
}
