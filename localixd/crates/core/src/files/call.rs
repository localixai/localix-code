//! The files family's calls, parsed from their params by the contract's own types, and what each
//! touches for the gate: its `root`.

use localixd_contracts::acp::Error;
use localixd_contracts::ext::files::{
    AtEntry, FILE_READ_BYTES, FilesCopyParams, FilesDeleteParams, FilesListParams, FilesReadParams,
    FilesRenameParams, FilesSearchParams, FilesWriteParams, InRoot, ReadLength, Root,
};
use localixd_contracts::wire::Whole;
use serde_json::Value;

use crate::access::touches::{Touched, Touches};
use crate::io::{FileRead, FilesOp, ReadSlice};
use crate::route::{Family, Parsed, params};

/// A client's request of a folder's files.
#[derive(Debug, PartialEq)]
pub enum Call {
    /// `_ai.localix/files/list`.
    List(Box<FilesListParams>),
    /// `_ai.localix/files/read`.
    Read(Box<FilesReadParams>),
    /// `_ai.localix/files/write`.
    Write(Box<FilesWriteParams>),
    /// `_ai.localix/files/mkdir`.
    Mkdir(Box<AtEntry>),
    /// `_ai.localix/files/rename`.
    Rename(Box<FilesRenameParams>),
    /// `_ai.localix/files/copy`.
    Copy(Box<FilesCopyParams>),
    /// `_ai.localix/files/delete`.
    Delete(Box<FilesDeleteParams>),
    /// `_ai.localix/files/search`.
    Search(Box<FilesSearchParams>),
    /// `_ai.localix/files/watch`.
    Watch(Box<InRoot>),
    /// `_ai.localix/files/unwatch`.
    Unwatch(Box<InRoot>),
}

/// A read's params: a slice (`offset`, `length`) is of the file's bytes, so only with `bytes`.
fn read(asked: FilesReadParams) -> Result<Box<FilesReadParams>, Error> {
    let sliced = asked.offset.is_some() || asked.length.is_some();
    if sliced && asked.bytes != Some(true) {
        let reason =
            serde_json::json!({ "reason": "offset and length read bytes: send bytes: true" });
        return Err(Error::invalid_params().data(reason));
    }
    Ok(Box::new(asked))
}

/// A real path as the root a call names.
pub(crate) fn real_root(folder: String) -> Result<Root, Error> {
    Root::try_from(folder).map_err(|_too_long| Error::internal_error().data("a root too long"))
}

/// The params of a method that may come without any: none, or `null`, is `{}`.
pub(crate) fn given(params: Value) -> Value {
    if params.is_null() {
        Value::Object(serde_json::Map::new())
    } else {
        params
    }
}

impl Family for Call {
    fn parse(method: &str, given: Value) -> Parsed<Self> {
        let given = self::given(given);
        Parsed::Mine(match method {
            "_ai.localix/files/list" => params(given).map(|p| Self::List(Box::new(p))),
            "_ai.localix/files/read" => params(given).and_then(read).map(Self::Read),
            "_ai.localix/files/write" => params(given).map(|p| Self::Write(Box::new(p))),
            "_ai.localix/files/mkdir" => params(given).map(|p| Self::Mkdir(Box::new(p))),
            "_ai.localix/files/rename" => params(given).map(|p| Self::Rename(Box::new(p))),
            "_ai.localix/files/copy" => params(given).map(|p| Self::Copy(Box::new(p))),
            "_ai.localix/files/delete" => params(given).map(|p| Self::Delete(Box::new(p))),
            "_ai.localix/files/search" => params(given).map(|p| Self::Search(Box::new(p))),
            "_ai.localix/files/watch" => params(given).map(|p| Self::Watch(Box::new(p))),
            "_ai.localix/files/unwatch" => params(given).map(|p| Self::Unwatch(Box::new(p))),
            _ => return Parsed::Other(given),
        })
    }

    fn method(&self) -> &'static str {
        match self {
            Self::List(_) => "_ai.localix/files/list",
            Self::Read(_) => "_ai.localix/files/read",
            Self::Write(_) => "_ai.localix/files/write",
            Self::Mkdir(_) => "_ai.localix/files/mkdir",
            Self::Rename(_) => "_ai.localix/files/rename",
            Self::Copy(_) => "_ai.localix/files/copy",
            Self::Delete(_) => "_ai.localix/files/delete",
            Self::Search(_) => "_ai.localix/files/search",
            Self::Watch(_) => "_ai.localix/files/watch",
            Self::Unwatch(_) => "_ai.localix/files/unwatch",
        }
    }
}

impl Call {
    /// Whether it puts something in the folder, as [`FilesOp::puts`] says of what it becomes.
    pub(super) const fn puts(&self) -> bool {
        match self {
            Self::Write(_) | Self::Mkdir(_) | Self::Rename(_) | Self::Copy(_) => true,
            Self::List(_)
            | Self::Read(_)
            | Self::Delete(_)
            | Self::Search(_)
            | Self::Watch(_)
            | Self::Unwatch(_) => false,
        }
    }

    /// The folder the call names, as the client wrote it.
    pub(crate) fn root(&self) -> &str {
        match self {
            Self::List(p) => p.root.as_str(),
            Self::Read(p) => p.root.as_str(),
            Self::Mkdir(p) => p.root.as_str(),
            Self::Write(p) => p.root.as_str(),
            Self::Rename(p) => p.root.as_str(),
            Self::Copy(p) => p.root.as_str(),
            Self::Delete(p) => p.root.as_str(),
            Self::Search(p) => p.root.as_str(),
            Self::Watch(p) | Self::Unwatch(p) => p.root.as_str(),
        }
    }
}

/// What a call does once its root is read: an operation on its files, or following them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Then {
    /// A call the shell makes in the root.
    Op(FilesOp),
    /// Follow the root's changes.
    Watch,
    /// Follow them no more.
    Unwatch,
}

impl From<Call> for Then {
    fn from(call: Call) -> Self {
        match call {
            Call::List(p) => Self::Op(FilesOp::List { path: p.path }),
            Call::Read(p) => {
                let read = if p.offset.is_some() || p.length.is_some() {
                    FileRead::Slice(ReadSlice {
                        offset: p.offset.map_or(0, Whole::get),
                        length: p
                            .length
                            .unwrap_or(ReadLength::constant::<FILE_READ_BYTES>()),
                    })
                } else {
                    FileRead::Whole {
                        bytes: p.bytes == Some(true),
                    }
                };
                Self::Op(FilesOp::Read { path: p.path, read })
            }
            Call::Write(p) => {
                let FilesWriteParams {
                    path,
                    content,
                    base,
                    ..
                } = *p;
                Self::Op(FilesOp::Write {
                    path,
                    content,
                    base,
                })
            }
            Call::Mkdir(p) => Self::Op(FilesOp::Mkdir { path: p.path }),
            Call::Rename(p) => {
                let FilesRenameParams { from, to, .. } = *p;
                Self::Op(FilesOp::Rename { from, to })
            }
            Call::Copy(p) => {
                let FilesCopyParams { from, to, .. } = *p;
                Self::Op(FilesOp::Copy { from, to })
            }
            Call::Delete(p) => Self::Op(FilesOp::Delete {
                path: p.path,
                recursive: p.recursive,
                trash: p.trash,
            }),
            Call::Search(p) => {
                let FilesSearchParams { query, limit, .. } = *p;
                Self::Op(FilesOp::Search { query, limit })
            }
            Call::Watch(_) => Self::Watch,
            Call::Unwatch(_) => Self::Unwatch,
        }
    }
}

/// Every files call touches its root.
impl Touches for Call {
    fn touches(&self) -> Touched<'_> {
        Touched::root(self.root())
    }

    fn decided(&mut self, folder: String) -> Result<(), Error> {
        let root = match self {
            Self::List(p) => &mut p.root,
            Self::Read(p) => &mut p.root,
            Self::Mkdir(p) => &mut p.root,
            Self::Write(p) => &mut p.root,
            Self::Rename(p) => &mut p.root,
            Self::Copy(p) => &mut p.root,
            Self::Delete(p) => &mut p.root,
            Self::Search(p) => &mut p.root,
            Self::Watch(p) | Self::Unwatch(p) => &mut p.root,
        };
        *root = real_root(folder)?;
        Ok(())
    }
}
