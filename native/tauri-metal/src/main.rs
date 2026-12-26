use std::ffi::c_void;
use tauri::Emitter;

static MUG: &[u8] = include_bytes!("../../../model-lab/models/mugClassic.glb");

extern "C" {
    fn render_mug(surface: *mut c_void, bytes: *const u8, len: usize, yaw: f64, tint: u32) -> bool;
    fn release_mug(surface: *mut c_void);
}

#[cfg(target_os = "macos")]
const BACKEND: &str = "Metal";
#[cfg(target_os = "windows")]
const BACKEND: &str = "Vulkan";

fn on_surface(
    window: &tauri::WebviewWindow,
    draw: impl FnOnce(*mut c_void) + Send + 'static,
) -> tauri::Result<()> {
    #[cfg(target_os = "macos")]
    {
        window.with_webview(move |webview| draw(webview.inner()))
    }
    #[cfg(target_os = "windows")]
    {
        let hwnd = window.hwnd()?.0 as usize;
        window.run_on_main_thread(move || draw(hwnd as *mut c_void))
    }
}

#[tauri::command]
fn pose(window: tauri::WebviewWindow, yaw: f64, tint: u32) -> Result<(), String> {
    let target = window.clone();
    on_surface(&window, move |surface| {
        let ok = unsafe { render_mug(surface, MUG.as_ptr(), MUG.len(), yaw, tint) };
        let _ = target.emit("presented", if ok { BACKEND } else { "" });
    })
    .map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![pose])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                use tauri::Manager;
                if let Some(w) = window.get_webview_window("main") {
                    let _ = on_surface(&w, |surface| unsafe { release_mug(surface) });
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("Mogup failed to start");
}
