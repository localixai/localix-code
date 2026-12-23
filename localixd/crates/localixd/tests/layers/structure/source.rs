//! A crate's working code as the structure rules read it: which of its top modules each file
//! names, how many methods each type has and which lints are set aside. Read from the tokens, so a comment or a string
//! names nothing and a path inside a macro counts as any other.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use proc_macro2::{Delimiter, TokenStream, TokenTree};
use quote::ToTokens as _;
use syn::{Attribute, ImplItem, Item, Meta};

/// A name one file takes from another top module of its crate.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(super) struct Taken {
    /// The top module of the file that names it.
    pub(super) from: String,
    /// The top module named.
    pub(super) to: String,
    /// What is taken of it: the first name after the module; the module itself when none follows.
    pub(super) name: String,
    /// The file, under `src/`.
    pub(super) file: String,
}

/// What the rules read of one crate.
#[derive(Debug, Default)]
pub(super) struct Source {
    pub(super) modules: BTreeSet<String>,
    pub(super) taken: BTreeSet<Taken>,
    /// Methods by the type they are on, `module::Type`, over every `impl` that is no trait's.
    pub(super) methods: BTreeMap<String, usize>,
    /// The lints set aside, each with how many times.
    pub(super) exceptions: BTreeMap<String, usize>,
}

/// One file: its module path under the crate, and its items that are not for tests alone.
struct File {
    shown: String,
    path: Vec<String>,
    items: Vec<Item>,
}

/// Reads the crate whose sources are under `src`.
pub(super) fn read(src: &Path) -> Source {
    let files = files(src);
    let modules: BTreeSet<String> = (files.iter())
        .filter_map(|file| file.path.first().cloned())
        .collect();
    let root = reexported(&files, &modules);
    let mut source = Source {
        modules,
        ..Source::default()
    };
    for file in &files {
        for (lint, count) in super::exceptions::of(&file.items) {
            *source.exceptions.entry(lint).or_default() += count;
        }
        let Some(own) = file.path.first() else {
            continue;
        };
        for (to, name) in names(file, &source.modules, &root) {
            if to != *own {
                source.taken.insert(Taken {
                    from: own.clone(),
                    to,
                    name,
                    file: file.shown.clone(),
                });
            }
        }
        for item in &file.items {
            if let Some((of, count)) = methods(item) {
                *source.methods.entry(format!("{own}::{of}")).or_default() += count;
            }
        }
    }
    source
}

/// Every file of working code under `src`: what a `#[cfg(test)]` declares is left out with all
/// that lies under it.
fn files(src: &Path) -> Vec<File> {
    let mut found = Vec::new();
    super::super::sources(src, &mut found);
    found.sort();
    let mut tests: Vec<PathBuf> = Vec::new();
    let mut files = Vec::new();
    for path in found {
        let text = std::fs::read_to_string(&path).unwrap();
        let parsed =
            syn::parse_file(&text).unwrap_or_else(|why| panic!("{}: {why}", path.display()));
        let (for_tests, items): (Vec<Item>, Vec<Item>) = (parsed.items.into_iter())
            .partition(|item| attributes(item).iter().any(only_for_tests));
        tests.extend(
            for_tests
                .iter()
                .filter_map(|item| declared(&path, src, item)),
        );
        files.push((path, items));
    }
    (files.into_iter())
        .filter(|(path, _)| {
            let folder = path.with_extension("");
            !(tests.iter())
                .any(|test| *path == *test || folder.starts_with(test.with_extension("")))
        })
        .map(|(path, items)| {
            let inner = path.strip_prefix(src).unwrap();
            let mut parts: Vec<String> = (inner.with_extension("").iter())
                .map(|part| part.to_string_lossy().into_owned())
                .collect();
            if parts.len() == 1 && matches!(parts[0].as_str(), "lib" | "main") {
                parts.clear();
            }
            File {
                shown: inner.display().to_string(),
                path: parts,
                items,
            }
        })
        .collect()
}

/// The file a `mod x;` in `file` declares, by its `#[path]` or by its name.
fn declared(file: &Path, src: &Path, item: &Item) -> Option<PathBuf> {
    let Item::Mod(module) = item else {
        return None;
    };
    if module.content.is_some() {
        return None;
    }
    let beside = file.parent()?;
    let named = module.attrs.iter().find_map(|attr| match &attr.meta {
        Meta::NameValue(pair) if pair.path.is_ident("path") => {
            Some(pair.value.to_token_stream().to_string())
        }
        Meta::NameValue(_) | Meta::Path(_) | Meta::List(_) => None,
    });
    if let Some(named) = named {
        return Some(beside.join(named.trim_matches('"')));
    }
    let root = file.parent() == Some(src) && matches!(file.file_stem()?.to_str()?, "lib" | "main");
    let folder = if root {
        beside.to_path_buf()
    } else {
        file.with_extension("")
    };
    Some(folder.join(format!("{}.rs", module.ident)))
}

/// Whether `attr` is a `cfg` that holds in tests alone.
fn only_for_tests(attr: &Attribute) -> bool {
    let Meta::List(list) = &attr.meta else {
        return false;
    };
    let said = list.tokens.to_string();
    let words: Vec<&str> = said.split(|c: char| !c.is_alphanumeric()).collect();
    list.path.is_ident("cfg") && words.contains(&"test") && !words.contains(&"not")
}

fn attributes(item: &Item) -> &[Attribute] {
    match item {
        Item::Const(item) => &item.attrs,
        Item::Enum(item) => &item.attrs,
        Item::Fn(item) => &item.attrs,
        Item::Impl(item) => &item.attrs,
        Item::Macro(item) => &item.attrs,
        Item::Mod(item) => &item.attrs,
        Item::Static(item) => &item.attrs,
        Item::Struct(item) => &item.attrs,
        Item::Trait(item) => &item.attrs,
        Item::Type(item) => &item.attrs,
        Item::Use(item) => &item.attrs,
        Item::ExternCrate(item) => &item.attrs,
        Item::ForeignMod(item) => &item.attrs,
        Item::Union(item) => &item.attrs,
        Item::TraitAlias(_) | Item::Verbatim(_) | _ => &[],
    }
}

/// How many methods an `impl` that is no trait's gives its type.
fn methods(item: &Item) -> Option<(String, usize)> {
    let Item::Impl(item) = item else { return None };
    if item.trait_.is_some() {
        return None;
    }
    let syn::Type::Path(of) = item.self_ty.as_ref() else {
        return None;
    };
    let methods = (item.items.iter())
        .filter(|inner| matches!(inner, ImplItem::Fn(_)))
        .count();
    Some((of.path.segments.last()?.ident.to_string(), methods))
}

/// What the crate's root gives under a name of its own (`pub use world::World`): the name to the
/// module it is of.
fn reexported(files: &[File], modules: &BTreeSet<String>) -> BTreeMap<String, String> {
    let mut given = BTreeMap::new();
    for file in files.iter().filter(|file| file.path.is_empty()) {
        for item in &file.items {
            let Item::Use(item) = item else { continue };
            for path in expanded(&trees(item.tree.to_token_stream())) {
                if let [module, .., name] = path.as_slice()
                    && modules.contains(module)
                {
                    given.insert(name.clone(), module.clone());
                }
            }
        }
    }
    given
}

/// The top modules `file` names, each with what it takes of it. A module imported whole
/// (`use crate::index`) is read on: what it takes is what follows `index::`.
fn names(
    file: &File,
    modules: &BTreeSet<String>,
    root: &BTreeMap<String, String>,
) -> BTreeSet<(String, String)> {
    let mut found = BTreeSet::new();
    let mut whole = BTreeSet::new();
    let code: Vec<TokenTree> = (file.items.iter())
        .flat_map(|item| trees(item.to_token_stream()))
        .collect();
    for path in absolute(&code, &file.path) {
        match path.as_slice() {
            [module] if modules.contains(module) => {
                whole.insert(module.clone());
            }
            [module, itself] if modules.contains(module) && itself == "self" => {
                whole.insert(module.clone());
            }
            [module, name, ..] if modules.contains(module) => {
                found.insert((module.clone(), name.clone()));
            }
            [name, ..] => {
                if let Some(module) = root.get(name) {
                    found.insert((module.clone(), name.clone()));
                }
            }
            [] => {}
        }
    }
    for module in whole {
        let mut taken = after(&code, &module);
        if taken.is_empty() {
            taken.insert(module.clone());
        }
        found.extend(taken.into_iter().map(|name| (module.clone(), name)));
    }
    found
}

/// The first name after each `module::` of `code`.
fn after(code: &[TokenTree], module: &str) -> BTreeSet<String> {
    let mut found = BTreeSet::new();
    for (at, tree) in code.iter().enumerate() {
        match tree {
            TokenTree::Ident(ident) if ident == module && !continues(code, at) => {
                if let Some(TokenTree::Ident(name)) = past_colons(&code[at + 1..]).first() {
                    found.insert(name.to_string());
                }
            }
            TokenTree::Group(group) => found.extend(after(&trees(group.stream()), module)),
            TokenTree::Ident(_) | TokenTree::Punct(_) | TokenTree::Literal(_) => {}
        }
    }
    found
}

/// Whether the name at `at` goes on a path (the `index` of `crate::index`), not starts one: a
/// type after its `:` starts one.
fn continues(code: &[TokenTree], at: usize) -> bool {
    let colon =
        |tree: &TokenTree| matches!(tree, TokenTree::Punct(punct) if punct.as_char() == ':');
    at.checked_sub(2)
        .is_some_and(|before| code[before..at].iter().all(colon))
}

/// Every path of `code` that starts at the crate's root, by `crate` or by enough `super`s of a
/// file whose module path is `own`: the names after the root.
fn absolute(code: &[TokenTree], own: &[String]) -> Vec<Vec<String>> {
    let mut found = Vec::new();
    for (at, tree) in code.iter().enumerate() {
        match tree {
            TokenTree::Ident(ident) if ident == "crate" => {
                found.extend(expanded(past_colons(&code[at + 1..])));
            }
            TokenTree::Ident(ident) if ident == "super" && !continues(code, at) => {
                let mut rest = past_colons(&code[at + 1..]);
                let mut up = 1;
                while matches!(rest.first(), Some(TokenTree::Ident(next)) if next == "super") {
                    rest = past_colons(&rest[1..]);
                    up += 1;
                }
                if up == own.len() {
                    found.extend(expanded(rest));
                }
            }
            TokenTree::Group(group) => found.extend(absolute(&trees(group.stream()), own)),
            TokenTree::Ident(_) | TokenTree::Punct(_) | TokenTree::Literal(_) => {}
        }
    }
    found
}

/// What follows a `::`; nothing when none is there.
fn past_colons(code: &[TokenTree]) -> &[TokenTree] {
    match code {
        [TokenTree::Punct(one), TokenTree::Punct(two), rest @ ..]
            if one.as_char() == ':' && two.as_char() == ':' =>
        {
            rest
        }
        _ => &[],
    }
}

/// The paths a path or an import tree at the start of `code` stands for: `a::{b, c::D}` is
/// `a::b` and `a::c::D`.
fn expanded(code: &[TokenTree]) -> Vec<Vec<String>> {
    match code.first() {
        Some(TokenTree::Ident(ident)) => {
            let rest = expanded(past_colons(&code[1..]));
            if rest.is_empty() {
                return vec![vec![ident.to_string()]];
            }
            (rest.into_iter())
                .map(|path| std::iter::once(ident.to_string()).chain(path).collect())
                .collect()
        }
        Some(TokenTree::Group(group)) if group.delimiter() == Delimiter::Brace => {
            trees(group.stream())
                .split(|tree| matches!(tree, TokenTree::Punct(punct) if punct.as_char() == ','))
                .flat_map(expanded)
                .collect()
        }
        Some(TokenTree::Group(_) | TokenTree::Punct(_) | TokenTree::Literal(_)) | None => {
            Vec::new()
        }
    }
}

pub(super) fn trees(stream: TokenStream) -> Vec<TokenTree> {
    stream.into_iter().collect()
}
