//! [`Machine`] on Windows: the host's name, the processors and the memory from the system's own
//! calls, the version and the system's own name from the registry's `CurrentVersion` key (what
//! `winver` reads), the zone's offset from its time zone information. The name a person gives a
//! Windows PC is its host name, so it is both.

use std::ptr;

use windows_sys::Win32::Foundation::{ERROR_SUCCESS, SYSTEMTIME};
use windows_sys::Win32::System::Registry::{
    HKEY_LOCAL_MACHINE, RRF_RT_REG_DWORD, RRF_RT_REG_SZ, RegGetValueW,
};
use windows_sys::Win32::System::SystemInformation::{
    ComputerNamePhysicalDnsHostname, GetComputerNameExW, GlobalMemoryStatusEx, MEMORYSTATUSEX,
};
use windows_sys::Win32::System::Threading::{ALL_PROCESSOR_GROUPS, GetActiveProcessorCount};
use windows_sys::Win32::System::Time::{
    GetTimeZoneInformation, TIME_ZONE_ID_INVALID, TIME_ZONE_INFORMATION,
};

use super::Windows;
use super::handle::wide;
use crate::machine::{Machine, MachineSaid, kept_os_name, offset_of_bias};

/// The key the system's version is kept under.
const CURRENT_VERSION: &str = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion";

/// The first build of Windows 11, whose registry still says "Windows 10" in `ProductName`.
const ELEVEN: u32 = 22_000;

impl Machine for Windows {
    fn system() -> MachineSaid {
        let number = |name| registry_number(name).map(|n| n.to_string());
        let kernel = match (
            number("CurrentMajorVersionNumber"),
            number("CurrentMinorVersionNumber"),
            registry_text("CurrentBuildNumber"),
        ) {
            (Some(major), Some(minor), Some(build)) => Some(format!("{major}.{minor}.{build}")),
            _ => None,
        };
        MachineSaid {
            kernel,
            hostname: hostname(),
            cpus: processors(),
            memory: memory(),
        }
    }

    fn own_name() -> Option<String> {
        hostname()
    }

    fn os_name() -> Option<String> {
        let product = registry_text("ProductName")?;
        let build = registry_text("CurrentBuildNumber").and_then(|build| build.parse().ok());
        let named = os_name_of(&product, registry_text("DisplayVersion").as_deref(), build);
        kept_os_name(&named)
    }

    fn utc_offset_minutes() -> Option<i32> {
        let mut zone = TIME_ZONE_INFORMATION {
            Bias: 0,
            StandardName: [0; 32],
            StandardDate: SYSTEMTIME_ZERO,
            StandardBias: 0,
            DaylightName: [0; 32],
            DaylightDate: SYSTEMTIME_ZERO,
            DaylightBias: 0,
        };
        // SAFETY: `zone` is a live, writable TIME_ZONE_INFORMATION the call fills in.
        let which = unsafe { GetTimeZoneInformation(&raw mut zone) };
        let extra = match which {
            TIME_ZONE_ID_INVALID => return None,
            ZONE_DAYLIGHT => zone.DaylightBias,
            _ => zone.StandardBias,
        };
        offset_of_bias(zone.Bias.checked_add(extra)?)
    }
}

/// `GetTimeZoneInformation`'s answer while daylight saving time is on.
const ZONE_DAYLIGHT: u32 = 2;

/// An empty moment, for a zone's dates the call fills in.
const SYSTEMTIME_ZERO: SYSTEMTIME = SYSTEMTIME {
    wYear: 0,
    wMonth: 0,
    wDayOfWeek: 0,
    wDay: 0,
    wHour: 0,
    wMinute: 0,
    wSecond: 0,
    wMilliseconds: 0,
};

/// `ProductName` as the system is called now (a build of Windows 11 says "Windows 10" there),
/// with its `DisplayVersion` (`24H2`).
fn os_name_of(product: &str, display: Option<&str>, build: Option<u32>) -> String {
    let product = match product.strip_prefix("Windows 10") {
        Some(rest) if build.is_some_and(|build| build >= ELEVEN) => format!("Windows 11{rest}"),
        _ => product.to_owned(),
    };
    match display.map(str::trim).filter(|display| !display.is_empty()) {
        Some(display) => format!("{product} {display}"),
        None => product,
    }
}

/// The host's name as the network knows it; none when the system does not say.
fn hostname() -> Option<String> {
    let mut size = 0_u32;
    // SAFETY: a null buffer with a size of 0 only asks how many units the name needs, into `size`.
    unsafe {
        GetComputerNameExW(
            ComputerNamePhysicalDnsHostname,
            ptr::null_mut(),
            &raw mut size,
        )
    };
    let mut buffer = vec![0_u16; usize::try_from(size).ok()?.max(1)];
    let mut written = u32::try_from(buffer.len()).ok()?;
    // SAFETY: `buffer` holds `written` units, as the call is told; it writes no more and says in
    // `written` how many it wrote, the nul not counted.
    let named = unsafe {
        GetComputerNameExW(
            ComputerNamePhysicalDnsHostname,
            buffer.as_mut_ptr(),
            &raw mut written,
        )
    };
    let name = String::from_utf16(buffer.get(..usize::try_from(written).ok()?)?).ok()?;
    (named != 0 && !name.is_empty()).then_some(name)
}

/// The logical processors of every group.
fn processors() -> Option<u64> {
    // SAFETY: the call reads no memory of ours.
    let count = unsafe { GetActiveProcessorCount(ALL_PROCESSOR_GROUPS) };
    (count > 0).then_some(u64::from(count))
}

/// The physical memory, in bytes.
fn memory() -> Option<u64> {
    let mut status = MEMORYSTATUSEX {
        dwLength: u32::try_from(size_of::<MEMORYSTATUSEX>()).ok()?,
        dwMemoryLoad: 0,
        ullTotalPhys: 0,
        ullAvailPhys: 0,
        ullTotalPageFile: 0,
        ullAvailPageFile: 0,
        ullTotalVirtual: 0,
        ullAvailVirtual: 0,
        ullAvailExtendedVirtual: 0,
    };
    // SAFETY: `status` is a `MEMORYSTATUSEX` whose `dwLength` says its size, as the call needs.
    let read = unsafe { GlobalMemoryStatusEx(&raw mut status) };
    (read != 0 && status.ullTotalPhys > 0).then_some(status.ullTotalPhys)
}

/// A number of the `CurrentVersion` key.
fn registry_number(name: &str) -> Option<u32> {
    let (key, value) = (wide(CURRENT_VERSION), wide(name));
    let mut number = 0_u32;
    let mut size = u32::try_from(size_of::<u32>()).ok()?;
    // SAFETY: the key and value names are nul-ended; `number` is a `u32` whose size `size` says,
    // and a DWORD alone is asked for, so the call writes four bytes at most.
    let read = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            key.as_ptr(),
            value.as_ptr(),
            RRF_RT_REG_DWORD,
            ptr::null_mut(),
            (&raw mut number).cast(),
            &raw mut size,
        )
    };
    (read == ERROR_SUCCESS).then_some(number)
}

/// A text of the `CurrentVersion` key.
fn registry_text(name: &str) -> Option<String> {
    let (key, value) = (wide(CURRENT_VERSION), wide(name));
    let ask = |data: *mut u16, size: &mut u32| {
        // SAFETY: the key and value names are nul-ended; `data` is null (only the size is asked)
        // or holds `size` bytes, as the call is told, and it writes no more.
        unsafe {
            RegGetValueW(
                HKEY_LOCAL_MACHINE,
                key.as_ptr(),
                value.as_ptr(),
                RRF_RT_REG_SZ,
                ptr::null_mut(),
                data.cast(),
                size,
            )
        }
    };
    let mut size = 0_u32;
    if ask(ptr::null_mut(), &mut size) != ERROR_SUCCESS {
        return None;
    }
    let mut buffer = vec![0_u16; usize::try_from(size).ok()?.div_ceil(2).max(1)];
    let mut size = u32::try_from(buffer.len().saturating_mul(2)).ok()?;
    if ask(buffer.as_mut_ptr(), &mut size) != ERROR_SUCCESS {
        return None;
    }
    let units = usize::try_from(size).ok()? / 2;
    let text = buffer.get(..units)?;
    let end = text
        .iter()
        .position(|unit| *unit == 0)
        .unwrap_or(text.len());
    String::from_utf16(text.get(..end)?).ok()
}

#[cfg(test)]
mod tests {
    use super::os_name_of;

    #[test]
    fn windows_eleven_is_named_so_though_its_registry_says_ten() {
        let name = |product, display, build| os_name_of(product, display, build);
        assert_eq!(
            name("Windows 10 Pro", Some("24H2"), Some(26_100)),
            "Windows 11 Pro 24H2"
        );
        assert_eq!(
            name("Windows 10 Pro", Some("22H2"), Some(19_045)),
            "Windows 10 Pro 22H2"
        );
        assert_eq!(
            name("Windows Server 2025", None, Some(26_100)),
            "Windows Server 2025"
        );
    }
}
