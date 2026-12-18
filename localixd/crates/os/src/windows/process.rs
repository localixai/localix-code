//! One process on Windows, by a handle of its own: while the handle is open its id is never given
//! to another, so what is asked of it is asked of that process. Whether it still runs, how it
//! ended, and its end as an event: the system's thread pool calls back once the handle is
//! signalled (`RegisterWaitForSingleObject`), so no thread of the daemon's waits for it.

use std::future::Future;
use std::io;
use std::os::windows::io::{AsHandle, AsRawHandle as _, BorrowedHandle, OwnedHandle};
use std::ptr;

use tokio::sync::oneshot;
use windows_sys::Win32::Foundation::{HANDLE, INVALID_HANDLE_VALUE, WAIT_TIMEOUT};
use windows_sys::Win32::Storage::FileSystem::SYNCHRONIZE;
use windows_sys::Win32::System::Threading::{
    GetExitCodeProcess, INFINITE, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    PROCESS_SET_QUOTA, PROCESS_TERMINATE, RegisterWaitForSingleObject, UnregisterWaitEx,
    WT_EXECUTEONLYONCE, WaitForSingleObject,
};

use super::handle::{check, owned};

/// A process, by a handle that may wait for it, read its end, end it and put it in a job.
#[derive(Debug)]
pub struct Process {
    handle: OwnedHandle,
    pid: u32,
}

impl Process {
    /// The process `pid`, which must be there (a child whose handle the caller still holds).
    ///
    /// # Errors
    /// What the system said (gone, not this user's).
    pub fn open(pid: u32) -> io::Result<Self> {
        let rights =
            SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA | PROCESS_TERMINATE;
        // SAFETY: the handle is owned by `owned`.
        let handle = unsafe { owned(OpenProcess(rights, 0, pid)) }?;
        Ok(Self { handle, pid })
    }

    /// A process the system started for this one, by the handle it gave.
    pub(crate) const fn started(handle: OwnedHandle, pid: u32) -> Self {
        Self { handle, pid }
    }

    /// Its id.
    #[must_use]
    pub const fn id(&self) -> u32 {
        self.pid
    }

    /// Whether it still runs.
    #[must_use]
    pub fn running(&self) -> bool {
        // SAFETY: the handle is open; a wait of no time only reads its state.
        unsafe { WaitForSingleObject(self.handle.as_raw_handle(), 0) == WAIT_TIMEOUT }
    }

    /// How it ended; none while it runs.
    #[must_use]
    pub fn exit_code(&self) -> Option<u32> {
        if self.running() {
            return None;
        }
        let mut code = 0_u32;
        // SAFETY: the handle is open with the right to read this.
        let said = unsafe { GetExitCodeProcess(self.handle.as_raw_handle(), &raw mut code) };
        (said != 0).then_some(code)
    }

    /// Its end: how it ended, once it has.
    ///
    /// # Errors
    /// What the system said when the wait cannot be armed or its end not read.
    pub fn ended(&self) -> impl Future<Output = io::Result<u32>> + Send + 'static {
        let armed = self.handle.try_clone().and_then(Ended::arm);
        async move {
            let mut armed = armed?;
            if let Some(told) = armed.told.take() {
                drop(told.await);
            }
            let mut code = 0_u32;
            // SAFETY: `armed.handle` stays open until `armed` drops; the process has ended.
            check(unsafe { GetExitCodeProcess(armed.handle.as_raw_handle(), &raw mut code) })?;
            Ok(code)
        }
    }
}

impl AsHandle for Process {
    fn as_handle(&self) -> BorrowedHandle<'_> {
        self.handle.as_handle()
    }
}

/// A wait the thread pool keeps for a handle, which tells `told` once it is signalled.
/// Owns a duplicated `handle` so the waited handle remains valid until `Drop` unregisters the wait.
struct Ended {
    wait: HANDLE,
    /// Where the callback sends, boxed so its place does not move while the wait is armed.
    sender: *mut Option<oneshot::Sender<()>>,
    told: Option<oneshot::Receiver<()>>,
    /// Kept open until after `Drop::drop` finishes `UnregisterWaitEx` (fields drop after `Drop`).
    handle: OwnedHandle,
}

// SAFETY: the wait's handle and the box are only touched by `Drop`, after the callback can no
// longer run; between, the callback alone reaches the box.
unsafe impl Send for Ended {}

impl Ended {
    /// Arms one wait for `handle`, keeping `handle` open until the wait is unregistered.
    fn arm(handle: OwnedHandle) -> io::Result<Self> {
        let (sender, told) = oneshot::channel();
        let sender = Box::into_raw(Box::new(Some(sender)));
        let mut wait = ptr::null_mut();
        // SAFETY: the callback gets `sender`, which lives until `Drop` has unregistered the
        // wait and waited for any callback running; `handle` is owned by `Self` and dropped
        // only after `Drop::drop` unregisters the wait.
        let armed = check(unsafe {
            RegisterWaitForSingleObject(
                &raw mut wait,
                handle.as_raw_handle(),
                Some(signalled),
                sender.cast(),
                INFINITE,
                WT_EXECUTEONLYONCE,
            )
        });
        if let Err(error) = armed {
            // SAFETY: the box was made above and nothing else has it.
            drop(unsafe { Box::from_raw(sender) });
            return Err(error);
        }
        Ok(Self {
            wait,
            sender,
            told: Some(told),
            handle,
        })
    }
}

impl Drop for Ended {
    fn drop(&mut self) {
        // SAFETY: the wait was armed here; `INVALID_HANDLE_VALUE` makes the call wait for a
        // callback that runs, so the box is freed only once nothing can reach it.
        unsafe {
            UnregisterWaitEx(self.wait, INVALID_HANDLE_VALUE);
            drop(Box::from_raw(self.sender));
        }
    }
}

/// The thread pool's callback: the handle was signalled; its sender tells once.
unsafe extern "system" fn signalled(context: *mut core::ffi::c_void, _timed_out: bool) {
    // SAFETY: `context` is the box `Ended::arm` made, alive until its wait is unregistered.
    let sender = unsafe { &mut *context.cast::<Option<oneshot::Sender<()>>>() };
    if let Some(sender) = sender.take() {
        // Nobody waiting any more is no error: the end is read from the handle all the same.
        let _unheard = sender.send(());
    }
}
