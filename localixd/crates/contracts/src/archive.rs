//! A build's archive as the file adapter reads it, member by member, before anything is written:
//! the shape the registry's checks decide from (`localixd_registry::archive::check_members`) and
//! the file adapter lists (`localixd_fs::archive::members`), so neither names the other (R1, R3).

/// What one member of an archive is, as its header says.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MemberKind {
    /// A folder.
    Folder,
    /// A file of this many bytes.
    File {
        /// Its size unpacked, as the archive states it.
        bytes: u64,
    },
    /// A symbolic link.
    Link {
        /// Where it points, as written in the archive (relative to the link's own folder).
        target: String,
    },
    /// A hard link: a second name for the member it names.
    HardLink {
        /// The member it names, as written in the archive.
        target: String,
    },
    /// Anything else an archive can hold: a device, a pipe, a sparse or continued file.
    Other,
}

/// One member of an archive: its name as the archive writes it, and what it is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Member {
    /// Its path inside the archive, `/` or `\` between the parts.
    pub name: String,
    /// What it is.
    pub kind: MemberKind,
}
