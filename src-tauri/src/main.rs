#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(windows)]
mod single_instance {
    use std::ffi::c_void;

    const ERROR_ALREADY_EXISTS: u32 = 183;
    const SW_RESTORE: i32 = 9;

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateMutexW(attrs: *const c_void, initial_owner: i32, name: *const u16) -> *mut c_void;
        fn GetLastError() -> u32;
        fn CloseHandle(handle: *mut c_void) -> i32;
    }

    #[link(name = "user32")]
    extern "system" {
        fn FindWindowW(class_name: *const u16, window_name: *const u16) -> *mut c_void;
        fn ShowWindow(hwnd: *mut c_void, cmd_show: i32) -> i32;
        fn SetForegroundWindow(hwnd: *mut c_void) -> i32;
    }

    pub struct Guard(*mut c_void);

    impl Drop for Guard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    CloseHandle(self.0);
                }
            }
        }
    }

    /// Acquires a per-user Windows Named Mutex so double-clicking NeonMusic twice
    /// focuses the existing window instead of opening two competing audio instances.
    pub fn acquire_or_focus_existing() -> Option<Guard> {
        let mut name: Vec<u16> = "Local\\NeonMusicRustSingleInstanceMutex".encode_utf16().collect();
        name.push(0);
        unsafe {
            let handle = CreateMutexW(std::ptr::null(), 1, name.as_ptr());
            if handle.is_null() {
                return Some(Guard(std::ptr::null_mut()));
            }
            if GetLastError() == ERROR_ALREADY_EXISTS {
                let mut title: Vec<u16> = "Vybe SO".encode_utf16().collect();
                title.push(0);
                let hwnd = FindWindowW(std::ptr::null(), title.as_ptr());
                if !hwnd.is_null() {
                    ShowWindow(hwnd, SW_RESTORE);
                    SetForegroundWindow(hwnd);
                }
                CloseHandle(handle);
                return None;
            }
            Some(Guard(handle))
        }
    }
}

fn main() {
    #[cfg(windows)]
    let _instance_guard = match single_instance::acquire_or_focus_existing() {
        Some(g) => g,
        None => return,
    };

    neonmusic_lib::run()
}
