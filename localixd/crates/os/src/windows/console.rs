//! A pseudo console (ConPTY): the terminal a Windows program runs in, read and written by the
//! daemon through two pipes of its own, served here and read and written as the runtime says
//! they are ready, so no thread of the daemon's is spent on one. A program is started in it by
//! the system's own call (std cannot pass a console), suspended until it is in its job, with
//! nothing of the daemon's handles: only the console's. Closing the console hangs up on what runs
//! in it (a close event, as a window closing sends) and ends its output; the system's close
//! waits for the output to be read, so it runs where a call may block.

use std::collections::BTreeMap;
use std::fs::OpenOptions;
use std::io;
use std::os::windows::io::{AsHandle as _, AsRawHandle as _, FromRawHandle as _, OwnedHandle};
use std::path::Path;
use std::ptr;
use std::sync::atomic::{AtomicU64, Ordering};

use tokio::net::windows::named_pipe::NamedPipeServer;
use windows_sys::Win32::System::Console::{
    COORD, ClosePseudoConsole, CreatePseudoConsole, ENABLE_VIRTUAL_TERMINAL_INPUT, GetStdHandle,
    HPCON, ResizePseudoConsole, STD_INPUT_HANDLE, SetConsoleMode,
};
use windows_sys::Win32::System::Threading::{
    CREATE_SUSPENDED, CREATE_UNICODE_ENVIRONMENT, CreateProcessW, DeleteProcThreadAttributeList,
    EXTENDED_STARTUPINFO_PRESENT, InitializeProcThreadAttributeList,
    PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, PROCESS_INFORMATION, ResumeThread, STARTF_USESTDHANDLES,
    STARTUPINFOEXW, TerminateProcess, UpdateProcThreadAttribute,
};

use super::command::{Launch, environment_block};
use super::handle::{check, wide, wide_path};
use super::job::Job;
use super::pipe::{self, Way};
use super::process::Process;

/// This process's own console input made raw, as a full-screen program makes it: what is typed
/// comes as the terminal sends it (virtual terminal input: a key, the pointer and focus as their
/// sequences), not echoed, not edited as a line. A program in a terminal of the daemon's that
/// reads a client's input as it was sent (the test kit's) asks for it.
///
/// # Errors
/// What the system said: the input is not a console.
pub fn raw_input() -> io::Result<()> {
    // SAFETY: takes no pointer; the handle it returns, or an invalid one, is only passed on.
    let input = unsafe { GetStdHandle(STD_INPUT_HANDLE) };
    // SAFETY: a handle of this process and a mode word; an invalid handle is refused, not used.
    check(unsafe { SetConsoleMode(input, ENABLE_VIRTUAL_TERMINAL_INPUT) })
}

/// The consoles this process made, for a pipe name no other has.
static MADE: AtomicU64 = AtomicU64::new(0);

/// A console's size in character cells, as the system takes it.
fn size(cols: u16, rows: u16) -> COORD {
    let cell = |count: u16| i16::try_from(count.max(1)).unwrap_or(i16::MAX);
    COORD {
        X: cell(cols),
        Y: cell(rows),
    }
}

/// A result the console calls give (`HRESULT`), read as an error when it is one.
fn hresult(said: i32) -> io::Result<()> {
    if said < 0 {
        Err(io::Error::from_raw_os_error(said))
    } else {
        Ok(())
    }
}

/// A pseudo console and the daemon's two ends of it.
#[derive(Debug)]
pub struct Console {
    handle: Option<HPCON>,
    /// What is typed: written here, read by the console.
    input: NamedPipeServer,
    /// What the program shows: written by the console, read here.
    output: NamedPipeServer,
}

impl Console {
    /// A console of `cols` by `rows`, its two pipes connected.
    ///
    /// # Errors
    /// What the system said.
    pub async fn open(cols: u16, rows: u16) -> io::Result<Self> {
        let made = MADE.fetch_add(1, Ordering::Relaxed);
        let base = format!(r"\\.\pipe\localixd-pty-{}-{made}", std::process::id());
        let (input_name, output_name) = (format!("{base}-in"), format!("{base}-out"));
        let input = pipe::serve(&input_name, true, Way::Out)?;
        let output = pipe::serve(&output_name, true, Way::In)?;
        // The console's own ends: plain handles, which it reads and writes on its own threads.
        let console_in = OpenOptions::new().read(true).open(&input_name)?;
        let console_out = OpenOptions::new().write(true).open(&output_name)?;
        input.connect().await?;
        output.connect().await?;
        let mut handle: HPCON = 0;
        // SAFETY: both ends are open for the call; the console keeps its own copies of them.
        hresult(unsafe {
            CreatePseudoConsole(
                size(cols, rows),
                console_in.as_raw_handle(),
                console_out.as_raw_handle(),
                0,
                &raw mut handle,
            )
        })?;
        Ok(Self {
            handle: Some(handle),
            input,
            output,
        })
    }

    /// The pipe what is typed is written to.
    #[must_use]
    pub const fn input(&self) -> &NamedPipeServer {
        &self.input
    }

    /// The pipe what the program shows is read from; it ends once the console is closed and
    /// all of it read.
    #[must_use]
    pub const fn output(&self) -> &NamedPipeServer {
        &self.output
    }

    /// Tells the console, and so its program, a new size.
    ///
    /// # Errors
    /// What the system said (the console is closed).
    pub fn resize(&self, cols: u16, rows: u16) -> io::Result<()> {
        let handle = self
            .handle
            .ok_or_else(|| io::Error::from(io::ErrorKind::BrokenPipe))?;
        // SAFETY: the console is open until `close`.
        hresult(unsafe { ResizePseudoConsole(handle, size(cols, rows)) })
    }

    /// Hangs up: what runs in it is sent a close event and its output ends once read whole. The
    /// system's call waits for that, so it is made where a call may block.
    pub fn close(&mut self) {
        if let Some(handle) = self.handle.take() {
            // SAFETY: the console was open and is closed once; `HPCON` is a plain number.
            let close = move || unsafe { ClosePseudoConsole(handle) };
            if let Ok(runtime) = tokio::runtime::Handle::try_current() {
                drop(runtime.spawn_blocking(close));
            } else {
                close();
            }
        }
    }

    /// Starts `launch` (`command::resolve`'s) in the console, in `cwd`, with exactly `env`, in
    /// `job` before it runs.
    ///
    /// # Errors
    /// What the system said (no such program, a folder that is not there).
    pub fn start(
        &self,
        launch: &Launch,
        env: &BTreeMap<String, String>,
        cwd: &Path,
        job: &Job,
    ) -> io::Result<Process> {
        let console = self
            .handle
            .ok_or_else(|| io::Error::from(io::ErrorKind::BrokenPipe))?;
        let mut line = wide(&launch.line());
        let block = environment_block(env);
        let folder = wide_path(cwd);
        let mut list = Attributes::new(console)?;
        let mut startup = STARTUPINFOEXW::default();
        startup.StartupInfo.cb = u32::try_from(size_of::<STARTUPINFOEXW>()).unwrap_or(0);
        // No handle of the daemon's: the program's standard streams are the console's.
        startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        startup.lpAttributeList = list.as_mut_ptr();
        let mut started = PROCESS_INFORMATION::default();
        let flags = EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT | CREATE_SUSPENDED;
        // SAFETY: every pointer is to a buffer alive across the call: the command line (which
        // the call may write), the nul-ended environment block and folder, the startup record
        // and its attribute list; no handle is inherited.
        check(unsafe {
            CreateProcessW(
                ptr::null(),
                line.as_mut_ptr(),
                ptr::null(),
                ptr::null(),
                0,
                flags,
                block.as_ptr().cast(),
                folder.as_ptr(),
                (&raw const startup).cast(),
                &raw mut started,
            )
        })?;
        // SAFETY: both handles were just given to this process and nothing else owns them.
        let (process, thread) = unsafe {
            (
                OwnedHandle::from_raw_handle(started.hProcess),
                OwnedHandle::from_raw_handle(started.hThread),
            )
        };
        if let Err(error) = job.assign(process.as_handle()) {
            // SAFETY: the process is still suspended and its handle is open; end it before it
            // can run outside the job (S3).
            unsafe { TerminateProcess(process.as_raw_handle(), 1) };
            return Err(error);
        }
        // SAFETY: the process is in its job and the thread's handle is open.
        if unsafe { ResumeThread(thread.as_raw_handle()) } == u32::MAX {
            let error = io::Error::last_os_error();
            drop(job.terminate());
            return Err(error);
        }
        Ok(Process::started(process, started.dwProcessId))
    }
}

impl Drop for Console {
    fn drop(&mut self) {
        self.close();
    }
}

/// A process's attribute list holding one attribute: the console it runs in.
struct Attributes {
    buffer: Vec<u64>,
}

impl Attributes {
    /// The list for `console`.
    fn new(console: HPCON) -> io::Result<Self> {
        let mut bytes = 0_usize;
        // SAFETY: a query of the size alone (the call fails, saying it).
        unsafe { InitializeProcThreadAttributeList(ptr::null_mut(), 1, 0, &raw mut bytes) };
        let mut buffer = vec![0_u64; bytes.div_ceil(8).max(1)];
        // SAFETY: `buffer` holds at least `bytes` bytes, aligned for the list.
        check(unsafe {
            InitializeProcThreadAttributeList(buffer.as_mut_ptr().cast(), 1, 0, &raw mut bytes)
        })?;
        let mut list = Self { buffer };
        // SAFETY: the list was initialized above; the console is passed by value, as its
        // attribute asks (the handle itself, `size_of::<HPCON>()` bytes).
        check(unsafe {
            UpdateProcThreadAttribute(
                list.as_mut_ptr(),
                0,
                PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE as usize,
                console as *const core::ffi::c_void,
                size_of::<HPCON>(),
                ptr::null_mut(),
                ptr::null(),
            )
        })?;
        Ok(list)
    }

    /// The list, for the startup record.
    fn as_mut_ptr(&mut self) -> *mut core::ffi::c_void {
        self.buffer.as_mut_ptr().cast()
    }
}

impl Drop for Attributes {
    fn drop(&mut self) {
        // SAFETY: the list was initialized by `new` and is deleted once.
        unsafe { DeleteProcThreadAttributeList(self.as_mut_ptr()) };
    }
}
