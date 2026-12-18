//! Who may use a file, a folder or a pipe on Windows: its access list. The daemon's own are its
//! owner's alone (S4): a protected access list with one entry, full access for the user the
//! daemon runs as (by their SID), nothing inherited from above; a folder's entry is inherited by
//! what is made in it. Written as SDDL (`D:P(A;OICI;FA;;;<SID>)`) and turned into the system's
//! form by the system, so no access list is built by hand.

use std::io;
use std::os::windows::io::{AsRawHandle as _, BorrowedHandle, FromRawHandle as _, OwnedHandle};
use std::path::Path;
use std::ptr;

use windows_sys::Win32::Foundation::{ERROR_SUCCESS, HLOCAL, LocalFree};
use windows_sys::Win32::Security::Authorization::{
    ConvertSecurityDescriptorToStringSecurityDescriptorW, ConvertSidToStringSidW,
    ConvertStringSecurityDescriptorToSecurityDescriptorW, GetNamedSecurityInfoW, SDDL_REVISION_1,
    SE_FILE_OBJECT, SetNamedSecurityInfoW, SetSecurityInfo,
};
use windows_sys::Win32::Security::{
    ACCESS_ALLOWED_ACE, ACE_HEADER, ACL, ACL_SIZE_INFORMATION, AclSizeInformation,
    DACL_SECURITY_INFORMATION, EqualSid, GetAce, GetAclInformation, GetSecurityDescriptorDacl,
    GetTokenInformation, OWNER_SECURITY_INFORMATION, PROTECTED_DACL_SECURITY_INFORMATION,
    PSECURITY_DESCRIPTOR, PSID, SECURITY_ATTRIBUTES, TOKEN_QUERY, TOKEN_USER, TokenUser,
};
use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

use super::handle::{check, wide, wide_path};

/// What a thing is made: a file's entry, or a folder's, which what is made in it inherits.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Kind {
    /// A file or a pipe.
    File,
    /// A folder.
    Folder,
}

/// The SID of the user this process runs as, from its token: kept as the token's own record.
pub(crate) struct Me {
    /// `TOKEN_USER` and the SID after it, aligned for the record.
    record: Vec<u64>,
}

impl Me {
    /// The user this process runs as.
    ///
    /// # Errors
    /// What the system said reading the token.
    pub(crate) fn now() -> io::Result<Self> {
        // SAFETY: the pseudo-handle of this process, open for as long as it runs.
        Self::of(unsafe { BorrowedHandle::borrow_raw(GetCurrentProcess()) })
    }

    /// The user the process `process` runs as (a handle that may query it).
    ///
    /// # Errors
    /// What the system said reading its token.
    pub(crate) fn of(process: BorrowedHandle<'_>) -> io::Result<Self> {
        let mut token = ptr::null_mut();
        // SAFETY: the process's handle is open for the call; `token` is written on success and
        // closed by the `OwnedHandle` that takes it.
        check(unsafe { OpenProcessToken(process.as_raw_handle(), TOKEN_QUERY, &raw mut token) })?;
        // SAFETY: `token` is a handle this call opened and nothing else owns.
        let token = unsafe { OwnedHandle::from_raw_handle(token) };
        let mut size = 0_u32;
        // SAFETY: a query of the size alone: no buffer, the size written to `size`.
        unsafe {
            GetTokenInformation(
                token.as_raw_handle(),
                TokenUser,
                ptr::null_mut(),
                0,
                &raw mut size,
            );
        }
        let words = usize::try_from(size).unwrap_or(0).div_ceil(8).max(1);
        let mut record = vec![0_u64; words];
        let bytes = u32::try_from(words.saturating_mul(8)).unwrap_or(u32::MAX);
        // SAFETY: `record` holds `bytes` writable bytes, aligned for `TOKEN_USER`.
        check(unsafe {
            GetTokenInformation(
                token.as_raw_handle(),
                TokenUser,
                record.as_mut_ptr().cast(),
                bytes,
                &raw mut size,
            )
        })?;
        Ok(Self { record })
    }

    /// The SID, borrowed from the record.
    pub(crate) fn sid(&self) -> PSID {
        // SAFETY: `record` holds the `TOKEN_USER` the system wrote, whose SID points into it.
        unsafe { (*self.record.as_ptr().cast::<TOKEN_USER>()).User.Sid }
    }

    /// Whether `other` is the same user.
    pub(crate) fn same(&self, other: &Self) -> bool {
        // SAFETY: both SIDs are valid while their records are.
        unsafe { EqualSid(self.sid(), other.sid()) != 0 }
    }

    /// The SID as text, `S-1-5-21-...`.
    ///
    /// # Errors
    /// What the system said.
    pub(crate) fn text(&self) -> io::Result<String> {
        let mut text = ptr::null_mut();
        // SAFETY: the SID is valid while `self` is; the text is freed by `Local`.
        check(unsafe { ConvertSidToStringSidW(self.sid(), &raw mut text) })?;
        let text = Local(text.cast());
        Ok(text.wide_text())
    }
}

/// Memory the system allocated for us, freed with `LocalFree`.
pub(crate) struct Local(pub(crate) HLOCAL);

impl Local {
    /// The nul-ended wide text it holds.
    fn wide_text(&self) -> String {
        let start = self.0.cast::<u16>();
        let mut length = 0_usize;
        // SAFETY: the system wrote a nul-ended string here; it is read up to its nul.
        unsafe {
            while *start.add(length) != 0 {
                length = length.saturating_add(1);
            }
            String::from_utf16_lossy(std::slice::from_raw_parts(start, length))
        }
    }
}

impl Drop for Local {
    fn drop(&mut self) {
        if !self.0.is_null() {
            // SAFETY: the system allocated this with `LocalAlloc`, and it is freed once.
            unsafe { LocalFree(self.0) };
        }
    }
}

/// A security descriptor made from SDDL: the owner alone, for a [`Kind`].
pub(crate) struct OwnerOnly {
    descriptor: Local,
    attributes: SECURITY_ATTRIBUTES,
}

// SAFETY: the descriptor is the system's memory, owned here alone and never written after it
// was made; sharing a read of it between threads is what the system's own calls do.
unsafe impl Send for OwnerOnly {}
// SAFETY: as above, only read.
unsafe impl Sync for OwnerOnly {}

impl OwnerOnly {
    /// The descriptor for a thing of `kind` that only the user this process runs as may use.
    ///
    /// # Errors
    /// What the system said.
    pub(crate) fn new(kind: Kind) -> io::Result<Self> {
        let inherit = match kind {
            Kind::File => "",
            Kind::Folder => "OICI",
        };
        let sddl = wide(&format!("D:P(A;{inherit};FA;;;{})", Me::now()?.text()?));
        let mut descriptor: PSECURITY_DESCRIPTOR = ptr::null_mut();
        // SAFETY: `sddl` is nul-ended; the descriptor is freed by `Local`.
        check(unsafe {
            ConvertStringSecurityDescriptorToSecurityDescriptorW(
                sddl.as_ptr(),
                SDDL_REVISION_1,
                &raw mut descriptor,
                ptr::null_mut(),
            )
        })?;
        let descriptor = Local(descriptor);
        let attributes = SECURITY_ATTRIBUTES {
            nLength: u32::try_from(size_of::<SECURITY_ATTRIBUTES>()).unwrap_or(0),
            lpSecurityDescriptor: descriptor.0,
            bInheritHandle: 0,
        };
        Ok(Self {
            descriptor,
            attributes,
        })
    }

    /// For a pipe server made with it: the attributes the system reads, as long as `self` lives.
    pub(crate) fn attributes(&self) -> *mut core::ffi::c_void {
        (&raw const self.attributes).cast_mut().cast()
    }

    /// Its access list.
    fn dacl(&self) -> io::Result<*mut ACL> {
        let (mut present, mut defaulted, mut dacl) = (0, 0, ptr::null_mut());
        // SAFETY: the descriptor is valid while `self` is; the list points into it.
        check(unsafe {
            GetSecurityDescriptorDacl(
                self.descriptor.0,
                &raw mut present,
                &raw mut dacl,
                &raw mut defaulted,
            )
        })?;
        Ok(dacl)
    }

    /// The file or folder at `path` takes this access list, protected from what is above it.
    ///
    /// # Errors
    /// What the system said (not its owner).
    pub(crate) fn apply_to_path(&self, path: &Path) -> io::Result<()> {
        let name = wide_path(path);
        let dacl = self.dacl()?;
        // SAFETY: `name` is nul-ended and `dacl` lives in `self`'s descriptor.
        let said = unsafe {
            SetNamedSecurityInfoW(
                name.as_ptr(),
                SE_FILE_OBJECT,
                DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION,
                ptr::null_mut(),
                ptr::null_mut(),
                dacl,
                ptr::null(),
            )
        };
        win32(said)
    }

    /// The open file `handle` (opened with the right to change who may use it) takes this list.
    ///
    /// # Errors
    /// What the system said.
    pub(crate) fn apply_to_handle(&self, handle: BorrowedHandle<'_>) -> io::Result<()> {
        let dacl = self.dacl()?;
        // SAFETY: the handle is open for the call; `dacl` lives in `self`'s descriptor.
        let said = unsafe {
            SetSecurityInfo(
                handle.as_raw_handle(),
                SE_FILE_OBJECT,
                DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION,
                ptr::null_mut(),
                ptr::null_mut(),
                dacl,
                ptr::null(),
            )
        };
        win32(said)
    }
}

/// An error code a call returned (not the thread's last error) as an error.
fn win32(code: u32) -> io::Result<()> {
    if code == ERROR_SUCCESS {
        Ok(())
    } else {
        Err(io::Error::from_raw_os_error(
            i32::try_from(code).unwrap_or(i32::MAX),
        ))
    }
}

/// The owner SID and access list of the file or folder at `path` with the descriptor holding them.
fn read(path: &Path) -> io::Result<(Local, PSID, *mut ACL)> {
    let name = wide_path(path);
    let (mut owner, mut dacl, mut descriptor) = (ptr::null_mut(), ptr::null_mut(), ptr::null_mut());
    // SAFETY: `name` is nul-ended; `owner` and `dacl` point into the descriptor `Local` frees.
    let said = unsafe {
        GetNamedSecurityInfoW(
            name.as_ptr(),
            SE_FILE_OBJECT,
            OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
            &raw mut owner,
            ptr::null_mut(),
            &raw mut dacl,
            ptr::null_mut(),
            &raw mut descriptor,
        )
    };
    win32(said)?;
    Ok((Local(descriptor), owner, dacl))
}

/// Whether `path` is owned by the user this process runs as and its access list lets in no one
/// else (S4): every entry must be a plain allow ACE naming this user, and at least one must exist.
pub(crate) fn only_mine(path: &Path) -> io::Result<bool> {
    let me = Me::now()?;
    let (_descriptor, owner, dacl) = read(path)?;
    // SAFETY: `owner` is either null or points into `_descriptor`; `me.sid()` is valid.
    if owner.is_null() || dacl.is_null() || unsafe { EqualSid(owner, me.sid()) } == 0 {
        return Ok(false);
    }
    let mut size = ACL_SIZE_INFORMATION::default();
    let bytes = u32::try_from(size_of::<ACL_SIZE_INFORMATION>()).unwrap_or(0);
    // SAFETY: `dacl` is valid while the descriptor lives; `size` holds `bytes` bytes.
    check(unsafe { GetAclInformation(dacl, (&raw mut size).cast(), bytes, AclSizeInformation) })?;
    let mut saw_me = false;
    for index in 0..size.AceCount {
        let mut entry = ptr::null_mut();
        // SAFETY: `index` is below the list's count; the entry points into the list.
        check(unsafe { GetAce(dacl, index, &raw mut entry) })?;
        // SAFETY: every entry starts with its header.
        let header = unsafe { *entry.cast::<ACE_HEADER>() };
        // Only plain `ACCESS_ALLOWED_ACE_TYPE` (0) entries are accepted; any other ACE type
        // (compound, object, callback, or unexpected deny/audit) fails closed.
        if header.AceType != 0 {
            return Ok(false);
        }
        // SAFETY: a plain allowing entry is an `ACCESS_ALLOWED_ACE`, its SID from `SidStart`.
        let sid = unsafe { (&raw mut (*entry.cast::<ACCESS_ALLOWED_ACE>()).SidStart).cast() };
        // SAFETY: both SIDs are valid for the call.
        if unsafe { EqualSid(sid, me.sid()) } == 0 {
            return Ok(false);
        }
        saw_me = true;
    }
    Ok(saw_me)
}

/// The access list of `path` as SDDL, for a message a person reads.
pub(crate) fn describe(path: &Path) -> io::Result<String> {
    let (descriptor, _owner, _dacl) = read(path)?;
    let mut text = ptr::null_mut();
    // SAFETY: the descriptor is valid; the text is freed by `Local`.
    check(unsafe {
        ConvertSecurityDescriptorToStringSecurityDescriptorW(
            descriptor.0,
            SDDL_REVISION_1,
            DACL_SECURITY_INFORMATION,
            &raw mut text,
            ptr::null_mut(),
        )
    })?;
    Ok(Local(text.cast()).wide_text())
}
