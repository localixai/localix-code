//! The editor's vendored scripts and their SHA-384s: the core every page runs, then a script a
//! language. Written by `scripts/editor/build.ts`, never by hand; a page runs each by its hash,
//! so a script that was altered never runs.

/// A vendored script: its name, its text, and the SHA-384 a page's policy runs it by.
pub(super) struct Script {
    pub(super) name: &'static str,
    pub(super) text: &'static str,
    pub(super) sha384: &'static str,
}

pub(super) const SCRIPTS: &[Script] = &[
    Script {
        name: "core",
        text: include_str!("vendor/core.js"),
        sha384: "C4SDTYQAztloOrBrcQSjOXoE0ksCMfCq+2IIYWeZKayU0d6w6h22uo127ADkegCj",
    },
    Script {
        name: "cpp",
        text: include_str!("vendor/cpp.js"),
        sha384: "/YoPo6x31a2pKhU9G5n15G8df0W/uZon4cAwNJ0q/fy0KC7StcmpghRvlwJYtosy",
    },
    Script {
        name: "css",
        text: include_str!("vendor/css.js"),
        sha384: "7k9huksryFJlo5lK0ICZjI1HzYzMtLqrQEIbzna0VtyefmpNRFCeWp1X54taxGVQ",
    },
    Script {
        name: "go",
        text: include_str!("vendor/go.js"),
        sha384: "JuGMAAMMLAR4uES+AXRBgh9o/GWN2JHDh2r0qY094vSXvtNLiMwOfQt9rDwxEzm4",
    },
    Script {
        name: "html",
        text: include_str!("vendor/html.js"),
        sha384: "KQ/IgGtVZI5caEXThZp8nxIbKKFz53V1p0qx10iWm4cMbZTjxdrtStOh3tc8WqCR",
    },
    Script {
        name: "java",
        text: include_str!("vendor/java.js"),
        sha384: "gOMvd247u8BVUjoutecYXcsFHKqhERe3e6Pv1C4R1V+HqFHjycXvFalwGYLJaP4g",
    },
    Script {
        name: "javascript",
        text: include_str!("vendor/javascript.js"),
        sha384: "XoG137gHnMcgwK6qo0qqNLlD/gwAo1PgptAc31m8x7a1zcbIu8cguM3qfpdFKJ7t",
    },
    Script {
        name: "json",
        text: include_str!("vendor/json.js"),
        sha384: "fOlRnLWACvYyztLYHeaeYXVxnXN8qCIE2JYsaXFUnsKB+PZxKtkcdKz+lMw3MHzE",
    },
    Script {
        name: "markdown",
        text: include_str!("vendor/markdown.js"),
        sha384: "Y/tdHllmX84B9ezkLekSpRAWftBYf8+8QufY35jDQP7JxWquecYpad2iT46+a0XT",
    },
    Script {
        name: "modes",
        text: include_str!("vendor/modes.js"),
        sha384: "COF+B+zV/TywcQbDe/0QMSd79JefJqcd7Ct5BTbIfrDiuIfSRE7QUZHYphIqmT7i",
    },
    Script {
        name: "php",
        text: include_str!("vendor/php.js"),
        sha384: "NudjUi8gFnkRXsLiHEcXBZs138AhmB9Km394zYxbvPUQsxWipLkKeAPPWxVuau4m",
    },
    Script {
        name: "preview",
        text: include_str!("vendor/preview.js"),
        sha384: "KIefXMrhm2IMDES+oORO/M7V7jcm2mHtA0qeGVE+B8rgVIvv1HuIoWm4ftgnYAZZ",
    },
    Script {
        name: "python",
        text: include_str!("vendor/python.js"),
        sha384: "4Kulv/GVDTTEZH8pgOtd0kmOPnhr7zg7Df4WrS91XUrbit5SUUYz+l10aSgkqlKQ",
    },
    Script {
        name: "rust",
        text: include_str!("vendor/rust.js"),
        sha384: "DpvEmxV40O/9gbtbgiMxg9cFLg9R6xk0gJnslDKutXIThBr4e1kQKh2X6nEdIRdY",
    },
    Script {
        name: "sql",
        text: include_str!("vendor/sql.js"),
        sha384: "521Uy7qsj0oF0E3mv3++6cmHGdlaGq/IJz2SpasQfw7FuYBABSpyyeL4BpSPWqD0",
    },
    Script {
        name: "xml",
        text: include_str!("vendor/xml.js"),
        sha384: "wveNgid1mbw5BzxDMSw4VDwkw9Lefk0JvwSeNklMHDUhdNE4ZXYDGCkNrlGMqQd8",
    },
    Script {
        name: "yaml",
        text: include_str!("vendor/yaml.js"),
        sha384: "cfRxJB1PkQn6iajt+b3668EFH1pFrl2JEmcBWHn8BndHYRKiUpwpzJT1Jh2KKXbH",
    },
];
