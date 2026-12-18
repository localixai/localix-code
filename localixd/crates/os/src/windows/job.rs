//! A tree of processes on Windows: a job object, which every process started in it, however deep,
//! belongs to, and which ends them all when its last handle closes (`KILL_ON_JOB_CLOSE`), so
//! nothing a child started outlives the daemon, even one killed without a word. A child is
//! started suspended, put in its job, and only then let run ([`resume`]), so nothing it starts
//! can escape the job by being quicker. A tree is asked to end by a Ctrl-Break to its process
//! group ([`ctrl_break`]: the child leads one) and ended by ending the job.

use std::io;
use std::os::windows::io::{AsRawHandle as _, BorrowedHandle, OwnedHandle};
use std::ptr;

use windows_sys::Win32::System::Console::{CTRL_BREAK_EVENT, GenerateConsoleCtrlEvent};
use windows_sys::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, TH32CS_SNAPTHREAD, THREADENTRY32, Thread32First, Thread32Next,
};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOBOBJECT_BASIC_ACCOUNTING_INFORMATION, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JobObjectBasicAccountingInformation, JobObjectExtendedLimitInformation,
    QueryInformationJobObject, SetInformationJobObject, TerminateJobObject,
};
use windows_sys::Win32::System::Threading::{
    CREATE_NEW_PROCESS_GROUP, CREATE_NO_WINDOW, CREATE_SUSPENDED, OpenThread, ResumeThread,
    THREAD_SUSPEND_RESUME,
};

use super::handle::{check, owned};

/// How a child that leads a tree is started: suspended until it is in its job, at the head of a
/// process group of its own (what a Ctrl-Break reaches).
pub const LEAD_FLAGS: u32 = CREATE_SUSPENDED | CREATE_NEW_PROCESS_GROUP;

/// How the one program meant to outlive its starter is started (in place of [`LEAD_FLAGS`]): not
/// suspended, at the head of a group of its own, with a console of its own no window shows (which
/// what it starts shares, so a Ctrl-Break reaches them). It stays in a job its starter is in: a
/// way out of one is refused by a job that does not allow it, so it is not asked.
pub const DETACHED_FLAGS: u32 = CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW;

/// The exit code of a process its job ended: Windows' own for a process ended by Ctrl-C or
/// Ctrl-Break (`STATUS_CONTROL_C_EXIT`), which reads as killed, not as a code it chose.
pub const KILLED: u32 = 0xC000_013A;

/// A job: the tree of processes it holds, ended when it is dropped.
#[derive(Debug)]
pub struct Job {
    handle: OwnedHandle,
}

impl Job {
    /// A new job that ends everything in it when its last handle closes.
    ///
    /// # Errors
    /// What the system said.
    pub fn new() -> io::Result<Self> {
        // SAFETY: no attributes and no name; the handle is owned by `owned`.
        let handle = unsafe { owned(CreateJobObjectW(ptr::null(), ptr::null())) }?;
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let size = u32::try_from(size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>()).unwrap_or(0);
        // SAFETY: the job's handle is open; `limits` is the class's record, `size` bytes.
        check(unsafe {
            SetInformationJobObject(
                handle.as_raw_handle(),
                JobObjectExtendedLimitInformation,
                (&raw const limits).cast(),
                size,
            )
        })?;
        Ok(Self { handle })
    }

    /// Puts the process `process` in the job; what it starts from now on is in it too.
    ///
    /// # Errors
    /// What the system said (the process is gone, or in a job that may not hold another).
    pub fn assign(&self, process: BorrowedHandle<'_>) -> io::Result<()> {
        // SAFETY: both handles are open for the call.
        check(unsafe {
            AssignProcessToJobObject(self.handle.as_raw_handle(), process.as_raw_handle())
        })
    }

    /// Ends every process in the job now, each with the code [`KILLED`].
    ///
    /// # Errors
    /// What the system said.
    pub fn terminate(&self) -> io::Result<()> {
        // SAFETY: the job's handle is open for the call.
        check(unsafe { TerminateJobObject(self.handle.as_raw_handle(), KILLED) })
    }

    /// Clears `KILL_ON_JOB_CLOSE` so closing this handle leaves any remaining members running
    /// (`Group::disarm`, R6).
    ///
    /// # Errors
    /// What the system said.
    pub fn disarm(&self) -> io::Result<()> {
        let limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        let size = u32::try_from(size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>()).unwrap_or(0);
        // SAFETY: the job's handle is open; `limits` is the class's record with zero limit flags.
        check(unsafe {
            SetInformationJobObject(
                self.handle.as_raw_handle(),
                JobObjectExtendedLimitInformation,
                (&raw const limits).cast(),
                size,
            )
        })
    }

    /// How many processes of the job are still there; none when the system will not say.
    #[must_use]
    pub fn active(&self) -> Option<u32> {
        let mut counts = JOBOBJECT_BASIC_ACCOUNTING_INFORMATION::default();
        let size = u32::try_from(size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>()).ok()?;
        // SAFETY: the job's handle is open; `counts` is the class's record, `size` bytes.
        let said = unsafe {
            QueryInformationJobObject(
                self.handle.as_raw_handle(),
                JobObjectBasicAccountingInformation,
                (&raw mut counts).cast(),
                size,
                ptr::null_mut(),
            )
        };
        (said != 0).then_some(counts.ActiveProcesses)
    }
}

/// Lets every thread of the suspended process `pid` run (a new one has one).
///
/// # Errors
/// What the system said when its threads cannot be listed or none could be resumed.
pub fn resume(pid: u32) -> io::Result<()> {
    // SAFETY: a snapshot of the machine's threads, owned by `owned`.
    let snapshot = unsafe { owned(CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0)) }?;
    let mut entry = THREADENTRY32 {
        dwSize: u32::try_from(size_of::<THREADENTRY32>()).unwrap_or(0),
        ..THREADENTRY32::default()
    };
    let mut resumed = false;
    // SAFETY: the snapshot is open; `entry` says its size as the call asks.
    let mut more = unsafe { Thread32First(snapshot.as_raw_handle(), &raw mut entry) } != 0;
    while more {
        if entry.th32OwnerProcessID == pid {
            // SAFETY: a handle to one thread, owned by `owned`, used once.
            let thread = unsafe { owned(OpenThread(THREAD_SUSPEND_RESUME, 0, entry.th32ThreadID)) };
            if let Ok(thread) = thread {
                // SAFETY: the thread's handle is open with the right to resume it.
                resumed |= unsafe { ResumeThread(thread.as_raw_handle()) } != u32::MAX;
            }
        }
        // SAFETY: as for the first.
        more = unsafe { Thread32Next(snapshot.as_raw_handle(), &raw mut entry) } != 0;
    }
    if resumed {
        Ok(())
    } else {
        Err(io::Error::new(
            io::ErrorKind::NotFound,
            format!("no thread of process {pid} to resume"),
        ))
    }
}

/// A Ctrl-Break to the process group `group` (the id of the process that leads it), which shares
/// this process's console.
///
/// # Errors
/// What the system said (this process has no console, or the group does not share it).
pub fn ctrl_break(group: u32) -> io::Result<()> {
    // SAFETY: a plain call on ids.
    check(unsafe { GenerateConsoleCtrlEvent(CTRL_BREAK_EVENT, group) })
}
