//! A slice of a file read through the shell (`files/read` with `offset` and `length`): a file past
//! `FILE_READ_BYTES` read a slice at a time with its whole size and time, the slice's bytes alone
//! and no hash; a slice past the end empty; a slice of a link out of the root refused as any read.

use localixd_contracts::ext::files::{FILE_READ_BYTES, ReadLength};
use localixd_contracts::wire::Base64;
use localixd_core::{FileRead, FilesDone, FilesOp, ReadSlice};

use super::{Files, Folder, path};

fn slice(at: &str, offset: u64, length: u64) -> FilesOp {
    FilesOp::Read {
        path: path(at),
        read: FileRead::Slice(ReadSlice {
            offset,
            length: ReadLength::new(length).unwrap(),
        }),
    }
}

#[tokio::test]
async fn a_file_past_the_limit_is_read_a_slice_at_a_time() {
    let root = Folder::new();
    let size = FILE_READ_BYTES + 1000;
    let bytes: Vec<u8> = (0..=255_u8)
        .cycle()
        .take(usize::try_from(size).unwrap())
        .collect();
    std::fs::write(root.at("v.mp4"), &bytes).unwrap();
    let files = Files::start();
    let mut read = Vec::new();
    let mut modified = None;
    while u64::try_from(read.len()).unwrap() < size {
        let at = u64::try_from(read.len()).unwrap();
        let FilesDone::Read(part) = files
            .call(&root, slice("v.mp4", at, FILE_READ_BYTES))
            .await
            .unwrap()
        else {
            panic!("not a read");
        };
        assert_eq!(
            (part.size.get(), part.hash.as_deref(), part.text.as_deref()),
            (size, None, None)
        );
        assert!(
            modified.is_none_or(|was| was == part.modified),
            "one version"
        );
        modified = Some(part.modified);
        read.extend(part.data.map(Base64::into_bytes).unwrap());
    }
    assert_eq!(read, bytes, "two slices make the file");
    let FilesDone::Read(past) = files
        .call(&root, slice("v.mp4", size + 5, 10))
        .await
        .unwrap()
    else {
        panic!("not a read");
    };
    assert_eq!(
        past.data.map(Base64::into_bytes),
        Some(Vec::new()),
        "past the end, nothing"
    );
}

#[tokio::test]
async fn a_slice_of_a_link_out_of_the_root_or_of_nothing_is_refused() {
    let (root, outside) = (Folder::new(), Folder::new());
    outside.write("secret", "no");
    root.link("leak", &outside.at("secret"));
    let files = Files::start();
    assert_eq!(
        files.said(&root, slice("leak", 0, 10)).await,
        "outside leak"
    );
    assert_eq!(
        files.said(&root, slice("gone", 0, 10)).await,
        "missing gone"
    );
}
