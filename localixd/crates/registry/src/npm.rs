//! An npm package installed as a checked download, never run through `npx`: the package's
//! version document read from the npm registry, its tarball pinned to the SHA-512 the document's
//! `dist.integrity` gives (the ACP registry pins no digest for a package), unpacked like a build
//! and run as `node <its bin>` with the person's own `node`. Dependencies it declares and does
//! not bundle are installed beside it by the person's own `npm`, with no install script run and
//! each tarball checked against the integrity its registry gives ([`NpmDependencies`]); the
//! lockfile npm writes stays as the record of what was installed.

use std::collections::BTreeSet;

use localixd_contracts::access::PathFlavor;
use localixd_contracts::wire::{base64, hex};
use serde_json::{Map, Value, json};

use crate::archive::{ArchiveKind, archive_kind, unsafe_name};
use crate::definition::{BinaryPlan, BuildDigest, PlanError, base, definition};
use crate::entry::{Entry, EntryVersion, Target};
use crate::names::{SpecError, is_npm_name, npm_bin};
use crate::path::{normalize, resolve_as, strictly_inside};

/// The published npm registry; `LOCALIXD_NPM_REGISTRY` points the daemon elsewhere.
pub const NPM_REGISTRY_URL: &str = "https://registry.npmjs.org";

/// A version's document is refused above 4 MiB (a large one is tens of KiB).
pub const RELEASE_MAX_BYTES: u64 = 4 * 1024 * 1024;

/// The folder an npm tarball unpacks to.
pub const TARBALL_FOLDER: &str = "package";

/// Dependencies an npm package declares and does not bundle: installed by the person's own `npm`
/// in the package's folder before the build is put in place, so a failure leaves nothing.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NpmDependencies {
    /// How many it declares and does not bundle.
    pub count: usize,
    /// The npm registry they are read from: the one the package came from.
    pub registry: String,
    /// The package's folder inside the build ([`TARBALL_FOLDER`]), where `npm install` runs.
    pub folder: &'static str,
}

/// A SHA-512 digest in lowercase hexadecimal, read from a subresource-integrity value.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Sha512(String);

impl Sha512 {
    /// The `sha512-<base64>` member of an integrity value (members split by spaces); none when
    /// it has none or its digest is not 64 bytes.
    #[must_use]
    pub fn from_integrity(integrity: &str) -> Option<Self> {
        let encoded = integrity
            .split_ascii_whitespace()
            .find_map(|member| member.strip_prefix("sha512-"))?;
        // 64 bytes are 88 characters, taken with their padding or without it.
        let padded = format!("{:=<88}", encoded.trim_end_matches('='));
        let bytes = base64::decode(&padded).ok()?;
        (bytes.len() == 64).then(|| Self(hex::encode(&bytes)))
    }

    /// The digest in lowercase hexadecimal.
    #[must_use]
    pub fn as_hex(&self) -> &str {
        &self.0
    }
}

/// An entry's npm package, pinned to one version.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NpmPackage {
    /// Its name, `@scope/name` or `name`.
    pub name: String,
    /// The one version.
    pub version: EntryVersion,
}

impl NpmPackage {
    /// The entry's npx package pinned as `harness add` pins it; none when it has none.
    ///
    /// # Errors
    /// [`SpecError`] for a spec that is not a plain name or not pinned to one version.
    pub fn of(entry: &Entry) -> Result<Option<Self>, SpecError> {
        (entry.distribution.npx.as_ref())
            .map(|npx| Self::pinned(&npx.package, &entry.version))
            .transpose()
    }

    /// The package of `spec` pinned to one version: the one `spec` names, or `version` when it
    /// names none. A range or a tag is refused, so what runs is what was looked at.
    ///
    /// # Errors
    /// [`SpecError`] for a spec that is not a plain name or not pinned to one version.
    pub fn pinned(spec: &str, version: &EntryVersion) -> Result<Self, SpecError> {
        // An `@` that begins the spec is its scope's.
        let (name, pinned) = match spec.rsplit_once('@').filter(|(name, _)| !name.is_empty()) {
            Some((name, pinned)) => (name, Some(pinned)),
            None => (spec, None),
        };
        if !is_npm_name(name) {
            return Err(SpecError::NotPlain {
                spec: spec.to_owned(),
            });
        }
        let version = match pinned {
            Some(pinned) => EntryVersion::parse(pinned).ok_or_else(|| SpecError::NotPinned {
                spec: spec.to_owned(),
            })?,
            None => version.clone(),
        };
        Ok(Self {
            name: name.to_owned(),
            version,
        })
    }

    /// Where its version document is: `<registry>/<name, its `/` as `%2f`>/<version>`.
    #[must_use]
    pub fn release_url(&self, registry: &str) -> String {
        let name = self.name.replace('/', "%2f");
        let base = registry.trim_end_matches('/');
        format!("{base}/{name}/{}", self.version.as_str())
    }
}

/// What a version document says of the package, checked.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NpmRelease {
    /// The tarball, under the registry the document came from.
    pub tarball: String,
    /// The tarball's SHA-512.
    pub integrity: Sha512,
    /// The script the package runs as, relative to the package's folder.
    pub bin: String,
    /// How many of its `dependencies` its tarball does not bundle (`bundleDependencies`).
    pub unbundled: usize,
    /// The npm registry the document came from, which its dependencies are read from too.
    pub registry: String,
}

/// Why a version document is not taken.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum NpmError {
    /// It is the document of another package or version.
    #[error("the npm registry answered for another package than {0}")]
    Other(String),
    /// Its `dist.integrity` holds no SHA-512.
    #[error("{0} has no sha512 integrity in the npm registry, so it is not installed")]
    NoIntegrity(String),
    /// Its tarball is not under the registry it was read from, or not a tarball.
    #[error("{name}'s tarball {tarball} is not a tarball under {registry}")]
    Tarball {
        /// The package.
        name: String,
        /// The address it gives.
        tarball: String,
        /// The registry read.
        registry: String,
    },
    /// It names no single script to run.
    #[error("{0} names no single script to run (bin)")]
    NoBin(String),
}

/// Reads `document`, the version document of `package` from `registry`.
///
/// # Errors
/// [`NpmError`] when it is another package's, has no SHA-512, a tarball elsewhere, or no script.
pub fn parse_release(
    document: &Value,
    package: &NpmPackage,
    registry: &str,
) -> Result<NpmRelease, NpmError> {
    let spec = format!("{}@{}", package.name, package.version.as_str());
    let field = |key: &str| document.get(key).and_then(Value::as_str);
    if field("name") != Some(package.name.as_str())
        || field("version") != Some(package.version.as_str())
    {
        return Err(NpmError::Other(spec));
    }
    let dist = document.get("dist");
    let integrity = dist
        .and_then(|dist| dist.get("integrity"))
        .and_then(Value::as_str)
        .and_then(Sha512::from_integrity)
        .ok_or_else(|| NpmError::NoIntegrity(spec.clone()))?;
    let tarball = dist
        .and_then(|dist| dist.get("tarball"))
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned();
    let under = format!("{}/", registry.trim_end_matches('/'));
    if !tarball.starts_with(&under) || archive_kind(&tarball) != Ok(ArchiveKind::Tar) {
        return Err(NpmError::Tarball {
            name: spec,
            tarball,
            registry: registry.to_owned(),
        });
    }
    let bin = bin_of(document.get("bin"), &package.name).ok_or(NpmError::NoBin(spec))?;
    Ok(NpmRelease {
        tarball,
        integrity,
        bin,
        unbundled: unbundled(document),
        registry: registry.trim_end_matches('/').to_owned(),
    })
}

/// The `dependencies` and `optionalDependencies` not named in `bundleDependencies` (or its older
/// spelling, which may be `true` for all of them). An optional dependency counts: a package that
/// ships its program per platform names each build there, and npm installs only the one that
/// fits this machine.
fn unbundled(document: &Value) -> usize {
    let names = ["dependencies", "optionalDependencies"]
        .iter()
        .filter_map(|key| document.get(key)?.as_object())
        .flat_map(|dependencies| dependencies.keys().map(String::as_str));
    let bundled = document
        .get("bundleDependencies")
        .or_else(|| document.get("bundledDependencies"));
    match bundled {
        Some(Value::Bool(true)) => 0,
        Some(Value::Array(listed)) => {
            let listed: BTreeSet<&str> = listed.iter().filter_map(Value::as_str).collect();
            names
                .collect::<BTreeSet<&str>>()
                .difference(&listed)
                .count()
        }
        Some(_) | None => names.collect::<BTreeSet<&str>>().len(),
    }
}

/// The package's script, the one `npx` would run, inside the package.
fn bin_of(bin: Option<&Value>, name: &str) -> Option<String> {
    let path = npm_bin(bin?, name)?;
    if unsafe_name(path) {
        return None;
    }
    // No `..` and not absolute, so normalising only drops `.` and doubled slashes.
    let path = normalize(path);
    let path = path.trim_start_matches('/');
    (!path.is_empty()).then(|| path.to_owned())
}

/// The build `release` becomes under `install_root`, a path as `paths` writes one: its tarball, pinned to its SHA-512,
/// unpacked into `<installRoot>/<id>/<version>`, run as `node <script>`; it needs `node`, and
/// `npm` too when it has dependencies to install.
///
/// # Errors
/// [`PlanError`] when the root is relative, the script climbs out, or the harness it becomes is
/// not a definition.
pub fn node_plan(
    entry: &Entry,
    package: &NpmPackage,
    release: &NpmRelease,
    paths: PathFlavor,
    install_root: &str,
) -> Result<BinaryPlan, PlanError> {
    let version = format!("{}/{}", entry.id, package.version.as_str());
    let dir = resolve_as(paths, install_root, &version)
        .filter(|_| paths.is_absolute(install_root))
        .ok_or(PlanError::RelativeRoot)?;
    let cmd = format!("{TARBALL_FOLDER}/{}", release.bin);
    let script = resolve_as(paths, &dir, &cmd)
        .filter(|script| strictly_inside(paths, script, &dir))
        .ok_or_else(|| PlanError::CommandOutside(release.bin.clone()))?;
    let npx = entry.distribution.npx.as_ref();
    let mut argv = vec!["node".to_owned(), script];
    argv.extend(npx.and_then(|npx| npx.args.clone()).into_iter().flatten());
    let mut map: Map<String, Value> = base(entry, npx.and_then(|npx| npx.env.as_ref()));
    map.insert(
        "requires".to_owned(),
        json!([{ "command": "node", "install": "install Node.js from https://nodejs.org", "url": "https://nodejs.org" }]),
    );
    let dependencies = (release.unbundled > 0).then(|| NpmDependencies {
        count: release.unbundled,
        registry: release.registry.clone(),
        folder: TARBALL_FOLDER,
    });
    Ok(BinaryPlan {
        definition: definition(map, &argv, None)?,
        target: Target {
            archive: release.tarball.clone(),
            sha256: None,
            cmd,
            args: None,
            env: None,
        },
        digest: BuildDigest::Sha512(release.integrity.clone()),
        dir,
        notes: Vec::new(),
        dependencies,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_integrity_value_gives_its_sha512_in_hex() {
        // `printf abc | openssl dgst -sha512 -binary | base64`
        let sri = "sha1-qZk+NkcGgWq6PiVxeFDCbJzQ2J0= sha512-3a81oZNherrMQXNJriBBMRLm+k6JqX6iCp7u5ktV05ohkpkqJ0/BqDa6PCOj/uu9RU1EI2Q86A4qmslPpUyknw==";
        let digest = Sha512::from_integrity(sri).unwrap();
        assert!(digest.as_hex().starts_with("ddaf35a193617aba"));
        assert_eq!(digest.as_hex().len(), 128);
        assert_eq!(
            Sha512::from_integrity("sha1-qZk+NkcGgWq6PiVxeFDCbJzQ2J0="),
            None
        );
        assert_eq!(Sha512::from_integrity("sha512-not*base64"), None);
        assert_eq!(Sha512::from_integrity("sha512-YWJj"), None);
        let unpadded = sri.trim_end_matches('=');
        assert_eq!(Sha512::from_integrity(unpadded), Some(digest));
        let longer = unpadded.replace("knw", "knwAA");
        assert_eq!(Sha512::from_integrity(&longer), None);
    }

    #[test]
    fn an_entrys_package_is_the_version_it_pins_or_the_entrys_own() {
        let of = |package: &str| {
            let entry = crate::parse_entry(&json!({
                "id": "agent", "name": "Agent", "version": "9.9.9", "description": "d",
                "distribution": { "npx": { "package": package } },
            }));
            let package = NpmPackage::of(&entry.unwrap()).map_err(|error| error.to_string())?;
            let package = package.unwrap();
            Ok::<_, String>((package.name, package.version.as_str().to_owned()))
        };
        let pinned = |name: &str, version: &str| Ok((name.to_owned(), version.to_owned()));
        assert_eq!(of("@scope/agent@2.0.1"), pinned("@scope/agent", "2.0.1"));
        assert_eq!(of("@scope/agent"), pinned("@scope/agent", "9.9.9"));
        assert_eq!(of("agent"), pinned("agent", "9.9.9"));
        for range in ["agent@^1.2.0", "agent@latest", "agent@"] {
            let why = format!("npx package \"{range}\" is not pinned to one version");
            assert_eq!(of(range), Err(why));
        }
        for other in ["-y", "--registry=x", "./agent", "a b@1.0.0", "@agent"] {
            let why = format!("npx package \"{other}\" is not a plain package name");
            assert_eq!(of(other), Err(why));
        }
    }

    #[test]
    fn the_dependencies_not_bundled_are_counted() {
        let deps = json!({ "a": "^1", "b": "^2", "c": "^3" });
        assert_eq!(unbundled(&json!({})), 0);
        assert_eq!(unbundled(&json!({ "dependencies": deps })), 3);
        assert_eq!(
            unbundled(&json!({ "dependencies": deps, "bundleDependencies": ["a", "c"] })),
            1
        );
        assert_eq!(
            unbundled(&json!({ "dependencies": deps, "bundledDependencies": true })),
            0
        );
    }

    #[test]
    fn optional_dependencies_are_counted_too() {
        let optional = json!({ "cli-linux-arm64": "1", "cli-darwin-arm64": "1" });
        assert_eq!(unbundled(&json!({ "optionalDependencies": optional })), 2);
        assert_eq!(
            unbundled(&json!({ "dependencies": { "a": "1" }, "optionalDependencies": optional })),
            3
        );
    }

    #[test]
    fn the_script_is_the_bin_named_as_the_package_or_the_only_one_and_inside_it() {
        let named = json!({ "some-acp": "dist/index.js", "other": "x.js" });
        assert_eq!(
            bin_of(Some(&named), "@s/some-acp").as_deref(),
            Some("dist/index.js")
        );
        assert_eq!(
            bin_of(Some(&json!({ "x": "./a.js" })), "y").as_deref(),
            Some("a.js")
        );
        assert_eq!(bin_of(Some(&json!("../out.js")), "y"), None);
        assert_eq!(
            bin_of(Some(&json!({ "a": "a.js", "b": "b.js" })), "y"),
            None
        );
        assert_eq!(bin_of(None, "y"), None);
    }
}
