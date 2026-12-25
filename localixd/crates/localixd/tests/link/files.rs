//! A file of the machine as a paired browser reads it on the go (`docs/channels.md`, "Files"): the
//! bytes of any place of it, said to be the file `files/read` names, no more of them than the
//! browser let come; refused where `files/read` is and for want of a file, `410`; ended as the
//! device's right there is taken, as the file is cut short, never holding up what a person says
//! meanwhile. Its bounds in time are `src/link/sealed/tests/files.rs`'s.

use std::fs::{File, OpenOptions};
use std::io::{Seek as _, SeekFrom, Write as _};
use std::path::{Path, PathBuf};

use crate::browser::Session;
use crate::rig::{Rig, ran_ok};
use localixd_channels::{ChannelId, Heard};
use localixd_conformance::{Failure, Outcome, ensure};
use serde_json::{Value, json};

/// Every channel's first window.
const WINDOW: usize = 262_144;

/// Bytes that tell their own place.
fn film(length: usize) -> Vec<u8> {
    (0..length)
        .map(|at| u8::try_from((at / 7 + at / 251) % 256).unwrap_or(0))
        .collect()
}

fn io(what: &str) -> impl Fn(std::io::Error) -> Failure + use<> {
    let what = what.to_owned();
    move |error| Failure(format!("{what}: {error}"))
}

/// A folder of the machine with `bytes` in its `film.mp4`: its path, and the file's.
fn folder(rig: &Rig, bytes: &[u8]) -> Result<(PathBuf, PathBuf), Failure> {
    let root = rig.home.work().join("films");
    std::fs::create_dir_all(&root).map_err(io("the folder"))?;
    let root = root.canonicalize().map_err(io("its real path"))?;
    let path = root.join("film.mp4");
    std::fs::write(&path, bytes).map_err(io("the film"))?;
    Ok((root, path))
}

/// Opens `path` of `root` with `more` params.
fn open(web: &mut Session, root: &Path, path: &str, more: Value) -> Result<ChannelId, Failure> {
    let mut asked = json!({ "root": root, "path": path });
    if let (Some(asked), Value::Object(more)) = (asked.as_object_mut(), more) {
        asked.extend(more);
    }
    web.open_stream_raw("files", asked.to_string().as_bytes())
}

/// The answer to file channel `id`, as JSON.
fn accepted(web: &mut Session, id: ChannelId) -> Result<Value, Failure> {
    let said = web.stream_heard()?;
    let Heard::Accepted(from, answer) = &said else {
        return Err(Failure(format!("open: {said:?}")));
    };
    ensure(*from == id, || format!("another's answer: {said:?}"))?;
    serde_json::from_slice(answer)
        .map_err(|error| Failure(format!("the answer is not JSON: {error}")))
}

/// The code file channel `id` was refused or reset with, whatever came of it before.
fn closed(web: &mut Session, id: ChannelId) -> Result<u16, Failure> {
    loop {
        let said = web.stream_heard()?;
        if let Heard::Closed(from, code, _) = &said {
            ensure(*from == id, || format!("another closed: {said:?}"))?;
            return Ok(*code);
        }
        ensure(!matches!(said, Heard::Done(_)), || {
            format!("not closed: {said:?}")
        })?;
    }
}

/// Everything file channel `id` gives to its end, each part taken as it comes.
fn whole(web: &mut Session, id: ChannelId) -> Result<Vec<u8>, Failure> {
    let mut bytes = Vec::new();
    loop {
        let said = web.stream_said()?;
        if said == Heard::Done(id) {
            return Ok(bytes);
        }
        let Heard::Bytes(from, part) = said else {
            return Err(Failure(format!("reading {id}: {said:?}")));
        };
        ensure(from == id, || format!("bytes of {from}, not {id}"))?;
        bytes.extend(part);
    }
}

/// How much has come on file channel `id` and waits for the browser's credit: a request answered
/// since says no more was on its way.
fn so_far(web: &mut Session, id: ChannelId) -> Result<usize, Failure> {
    web.request("_ai.localix/daemon/info", &json!({}))?;
    let mut bytes = 0;
    while let Some(said) = web.streams.pop_front() {
        let Heard::Bytes(from, part) = said else {
            return Err(Failure(format!("so far on {id}: {said:?}")));
        };
        ensure(from == id, || format!("bytes of {from}, not {id}"))?;
        bytes += part.len();
    }
    Ok(bytes)
}

/// The device's rule of reading files.
fn rule(rig: &Rig, web: &mut Session, list: &str) -> Outcome {
    let device = web.device().ok_or_else(|| Failure("no device".into()))?;
    ran_ok(
        &rig.command(&["devices", list, &device, "files.read"])?,
        "devices",
    )?;
    for _ in 0..100 {
        let changed = web.told("_ai.localix/access/changed")?;
        if changed["access"]["decisions"]["files.read"] == list {
            return Ok(());
        }
    }
    Err(Failure(format!("reading files was never {list}")))
}

pub(crate) fn link_a_browser_reads_a_file_from_any_place(rig: &mut Rig) -> Outcome {
    let (_browser, mut web) = rig.paired()?;
    let bytes = film(900_001);
    let (root, path) = folder(rig, &bytes)?;

    // The whole of it, larger than a channel's window, and the file `files/read` names.
    let id = open(&mut web, &root, "film.mp4", json!({}))?;
    let said = accepted(&mut web, id)?;
    ensure(whole(&mut web, id)? == bytes, || "the whole film".into())?;
    let slice =
        json!({ "root": root, "path": "film.mp4", "bytes": true, "offset": 0, "length": 1 });
    let read = web.request("_ai.localix/files/read", &slice)?["result"].clone();
    ensure(
        said == json!({ "size": 900_001, "modified": read["modified"] }) && read["size"] == 900_001,
        || format!("{said} is not {read}"),
    )?;

    // From a place to a place, over the end, from the end and past it.
    for (offset, length, wanted) in [
        (500_000, Some(300_000), &bytes[500_000..800_000]),
        (900_000, Some(5_000), &bytes[900_000..]),
        (899_000, None, &bytes[899_000..]),
        (900_001, None, &[][..]),
        (5_000_000, Some(10), &[][..]),
        (7, Some(0), &[][..]),
    ] {
        let id = open(
            &mut web,
            &root,
            "film.mp4",
            json!({ "offset": offset, "length": length }),
        )?;
        accepted(&mut web, id)?;
        let part = whole(&mut web, id)?;
        ensure(part == wanted, || {
            format!("{offset} + {length:?}: {} bytes", part.len())
        })?;
    }

    // A place past what 32 bits count, in a file that is mostly a hole.
    let mut large = OpenOptions::new()
        .write(true)
        .open(&path)
        .map_err(io("the film"))?;
    large
        .seek(SeekFrom::Start(5 << 30))
        .and_then(|_| large.write_all(b"far away"))
        .map_err(io("a far place"))?;
    let id = open(
        &mut web,
        &root,
        "film.mp4",
        json!({ "offset": 5_u64 << 30 }),
    )?;
    let said = accepted(&mut web, id)?;
    ensure(said["size"] == (5_u64 << 30) + 8, || format!("{said}"))?;
    ensure(whole(&mut web, id)? == b"far away", || "a far place".into())
}

/// "At most `window` bytes come before the device's first `CREDIT`", which every channel starts
/// with otherwise; and what a person says is answered while the film waits.
pub(crate) fn link_a_file_comes_no_faster_than_the_browser_lets_it(rig: &mut Rig) -> Outcome {
    let (_browser, mut web) = rig.paired()?;
    let (root, _) = folder(rig, &film(2_000_000))?;
    for (window, first) in [(None, WINDOW), (Some(40_000), 40_000)] {
        let id = open(&mut web, &root, "film.mp4", json!({ "window": window }))?;
        accepted(&mut web, id)?;
        // More of the file than was let come is never read ahead of the credit onto the link.
        let came = so_far(&mut web, id)?;
        ensure(came == first, || format!("{window:?}: {came} came"))?;
        web.grant(id, 1_000)?;
        let more = so_far(&mut web, id)?;
        ensure(more == 1_000, || format!("{window:?}: {more} more"))?;
        web.drop_stream(id)?;
    }
    Ok(())
}

/// "reaches what `files/read` does", "`410` where there is no such file", "`400` for bad params",
/// "`429` past 16 files open on the stream"
pub(crate) fn link_a_file_is_refused_as_files_read_refuses_it(rig: &mut Rig) -> Outcome {
    let (_browser, mut web) = rig.paired()?;
    let (root, path) = folder(rig, b"a film")?;
    std::fs::write(rig.home.work().join("private.txt"), "outside").map_err(io("a file"))?;
    std::os::unix::fs::symlink(&path, root.join("link.mp4")).map_err(io("a link"))?;
    let own = rig.home.path().canonicalize().map_err(io("the daemon's"))?;
    let above = own.parent().map_or_default(Path::to_path_buf);
    let inside = own.strip_prefix(&above).unwrap_or(&own).join("access.toml");
    let inside = inside.display().to_string();
    let refused: &[(&Path, &str, u16)] = &[
        (&root, "no.mp4", 410),
        (&root, ".", 400),
        (&root, "../private.txt", 400),
        (&root, "link.mp4", 410),
        (&root.join("gone"), "film.mp4", 410),
        (&path, "film.mp4", 410),
        (Path::new("films"), "film.mp4", 400),
        (&own, "daemon.toml", 403),
        (&above, &inside, 403),
    ];
    for (root, name, code) in refused {
        let id = open(&mut web, root, name, json!({}))?;
        let said = closed(&mut web, id)?;
        ensure(said == *code, || {
            format!("{}/{name}: {said}", root.display())
        })?;
    }
    for more in [
        json!({ "window": 0 }),
        json!({ "window": WINDOW + 1 }),
        json!({ "offset": -1 }),
        json!({ "path": 7 }),
    ] {
        let id = open(&mut web, &root, "film.mp4", more.clone())?;
        let said = closed(&mut web, id)?;
        ensure(said == 400, || format!("{more}: {said}"))?;
    }
    // Sixteen stand; the seventeenth waits for none of them, and one let go makes room.
    std::fs::write(&path, film(400_000)).map_err(io("the film"))?;
    let mut open_now = Vec::new();
    for _ in 0..16 {
        let id = open(&mut web, &root, "film.mp4", json!({ "window": 1 }))?;
        accepted(&mut web, id)?;
        so_far(&mut web, id)?;
        open_now.push(id);
    }
    let id = open(&mut web, &root, "film.mp4", json!({}))?;
    let said = closed(&mut web, id)?;
    ensure(said == 429, || format!("the seventeenth: {said}"))?;
    web.drop_stream(open_now[0])?;
    web.request("_ai.localix/daemon/info", &json!({}))?;
    let id = open(&mut web, &root, "film.mp4", json!({ "length": 5 }))?;
    accepted(&mut web, id)?;
    ensure(whole(&mut web, id)?.len() == 5, || "room again".into())
}

/// "`REJECT 403` for a device that may not read there", "`RESET 403` once the device may no longer
/// read there" (S1)
pub(crate) fn link_a_file_ends_as_the_right_to_read_it_is_taken(rig: &mut Rig) -> Outcome {
    let (_browser, mut web) = rig.paired()?;
    let (root, _) = folder(rig, &film(900_000))?;
    let id = open(&mut web, &root, "film.mp4", json!({ "window": 1_000 }))?;
    accepted(&mut web, id)?;
    so_far(&mut web, id)?;
    rule(rig, &mut web, "deny")?;
    let said = closed(&mut web, id)?;
    ensure(said == 403, || format!("the right taken: {said}"))?;
    let id = open(&mut web, &root, "film.mp4", json!({}))?;
    let said = closed(&mut web, id)?;
    ensure(said == 403, || format!("no right: {said}"))?;
    // Where the owner is asked, the stream asks nobody: the device goes by `files/read`.
    rule(rig, &mut web, "ask")?;
    let id = open(&mut web, &root, "film.mp4", json!({}))?;
    let said = closed(&mut web, id)?;
    ensure(said == 403, || format!("a right to ask for: {said}"))?;
    rule(rig, &mut web, "allow")?;
    let id = open(&mut web, &root, "film.mp4", json!({ "length": 9 }))?;
    accepted(&mut web, id)?;
    ensure(whole(&mut web, id)? == film(9), || "allowed again".into())
}

/// "`409` when the file ended before the bytes it had when it was opened"
pub(crate) fn link_a_file_cut_short_is_said(rig: &mut Rig) -> Outcome {
    let (_browser, mut web) = rig.paired()?;
    let (root, path) = folder(rig, &film(3_000_000))?;
    let id = open(&mut web, &root, "film.mp4", json!({ "window": 1_000 }))?;
    accepted(&mut web, id)?;
    so_far(&mut web, id)?;
    File::create(&path)
        .and_then(|cut| cut.set_len(500_000))
        .map_err(io("cut short"))?;
    web.grant(id, 3_000_000)?;
    let said = closed(&mut web, id)?;
    ensure(said == 409, || format!("cut short: {said}"))
}
