// Sin consola en release en Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod archive;
mod clipboard;
mod commands;
mod fsio;
#[cfg(target_os = "linux")]
mod pdf_native;
mod protocol;
mod share;
mod state;

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use plugin_core::PluginRegistry;
use state::AppCtx;

fn main() {
    #[cfg(target_os = "linux")]
    disable_web_accessibility();

    let data_dir = plugin_core::default_data_dir();
    let launch_args = collect_launch_args();

    let mut builder = tauri::Builder::default();
    // Instancia única (debe ser el primer plugin). Se omite con `--new-window`
    // y cuando hay `UV_DATA_DIR` (tests/E2E/portátil) para no bloquear esas ejecuciones.
    if single_instance_enabled() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            on_second_instance(app, argv, cwd);
        }));
    }
    builder
        .plugin(tauri_plugin_dialog::init())
        .register_uri_scheme_protocol("uvplugin", protocol::handle)
        .setup(move |app| {
            use tauri::Manager;
            let registry = PluginRegistry::new(&data_dir)?;
            let resource_dir = app.path().resource_dir().ok();
            match registry.ensure_bundled_plugins(&bundled_search_dirs(resource_dir)) {
                Ok(ids) if !ids.is_empty() => eprintln!("[visor] plugins integrados instalados: {ids:?}"),
                Ok(_) => {}
                Err(e) => eprintln!("[visor] error instalando plugins integrados: {e}"),
            }
            let ctx = AppCtx::new(registry, launch_args.clone());
            let app_handle = app.handle().clone();
            ctx.share.set_on_change(std::sync::Arc::new(move || {
                use tauri::Emitter;
                let _ = app_handle.emit("visor://share-updated", ());
            }));
            let note_handle = app.handle().clone();
            ctx.share.set_on_note_received(std::sync::Arc::new(move |note| {
                use tauri::Emitter;
                let _ = note_handle.emit("visor://share-note", note);
                let _ = note_handle.emit("visor://share-updated", ());
            }));
            let recv_handle = app.handle().clone();
            ctx.share.set_on_file_received(std::sync::Arc::new(move |path, device_name| {
                use tauri::{Emitter, Manager};
                let path_str = path.to_string_lossy().into_owned();
                let _ = recv_handle.emit("visor://open-files", vec![path_str.clone()]);
                let _ = recv_handle.emit(
                    "visor://share-received",
                    serde_json::json!({ "path": path_str, "deviceName": device_name }),
                );
                if let Some(w) = recv_handle.get_webview_window("main") {
                    if w.is_minimized().unwrap_or(false) {
                        let _ = w.unminimize();
                    }
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }));
            app.manage(ctx);
            #[cfg(target_os = "linux")]
            if let Some(window) = app.get_webview_window("main") {
                connect_webkit_fullscreen(&window)?;
                connect_webkit_recovery(&window)?;
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                use tauri::{Emitter, Manager};
                if window.label() != "main" {
                    return;
                }
                // Si la UI no arrancó todavía (o falló el setup) se cierra sin preguntar.
                if let Some(ctx) = window.try_state::<AppCtx>() {
                    if ctx.ui_ready.load(Ordering::Relaxed) && !ctx.allow_close.load(Ordering::Relaxed) {
                        let wait = ctx
                            .close_guard
                            .lock()
                            .is_ok_and(|mut guard| guard.wait_for_ui(std::time::Instant::now()));
                        if wait {
                            api.prevent_close();
                            let _ = window.emit("visor://close-requested", ());
                        } else {
                            eprintln!("[visor] la interfaz no responde: se cierra sin confirmar");
                        }
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::open_file_dialog,
            commands::save_file_dialog,
            commands::open_plugin_package_dialog,
            commands::open_plugin_folder_dialog,
            commands::read_file_bytes,
            commands::write_file_base64,
            commands::get_file_metadata,
            commands::list_plugins,
            commands::resolve_plugin_for_path,
            commands::install_plugin_package,
            commands::install_plugin_dir,
            commands::uninstall_plugin,
            commands::set_plugin_enabled,
            commands::invoke_plugin_backend,
            commands::get_app_state,
            commands::save_app_state,
            commands::get_launch_args,
            commands::get_platform,
            commands::open_external_url,
            commands::set_window_theme,
            commands::list_sibling_files,
            commands::office_fonts,
            commands::open_file_location,
            commands::create_new_document,
            commands::copy_image_to_clipboard,
            commands::confirm_close_window,
            commands::acknowledge_close_request,
            commands::take_recovery_notice,
            commands::share_get_status,
            commands::share_start_pairing,
            commands::share_stop_server,
            commands::share_send_file,
            commands::share_send_note,
            commands::share_get_notes,
            commands::share_quick_qr,
            commands::share_rename_device,
            commands::share_remove_device,
            commands::word_layout,
            commands::pdf_native_open,
            commands::pdf_native_render,
            commands::pdf_native_close,
            commands::open_folder_dialog,
            commands::archive_list,
            commands::archive_extract_entry_temp,
            commands::archive_extract_entry_to,
            commands::archive_extract_all,
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar Visor Universal");
}

#[cfg(target_os = "linux")]
fn connect_webkit_fullscreen(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    use webkit2gtk::WebViewExt;

    let enter_window = window.clone();
    let leave_window = window.clone();
    window.with_webview(move |webview| {
        let view = webview.inner();
        view.connect_enter_fullscreen(move |_| enter_window.set_fullscreen(true).is_ok());
        view.connect_leave_fullscreen(move |_| leave_window.set_fullscreen(false).is_ok());
    })
}

/// WebKitGTK 2.52 aborta al mover el cursor por texto editable si hay accesibilidad activa
/// (<https://github.com/WebKit/WebKit/pull/85631>). La dirección vacía desconecta solo el
/// contenido web; quien necesite un lector de pantalla puede definir la variable a mano.
#[cfg(target_os = "linux")]
fn disable_web_accessibility() {
    const VARIABLE: &str = "WEBKIT_A11Y_BUS_ADDRESS";
    if std::env::var_os(VARIABLE).is_none() {
        std::env::set_var(VARIABLE, "");
    }
}

/// Si muere el proceso que pinta la UI, la recarga (la sesión se restaura desde
/// app-state.json) y mientras tanto deja cerrar la ventana sin preguntar.
#[cfg(target_os = "linux")]
fn connect_webkit_recovery(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    use tauri::Manager;
    use webkit2gtk::{WebProcessTerminationReason, WebViewExt};

    let app = window.app_handle().clone();
    window.with_webview(move |webview| {
        webview.inner().connect_web_process_terminated(move |view, reason| {
            if reason == WebProcessTerminationReason::TerminatedByApi {
                return;
            }
            let ctx = app.state::<AppCtx>();
            ctx.ui_ready.store(false, Ordering::Relaxed);
            if let Ok(mut guard) = ctx.close_guard.lock() {
                guard.acknowledge();
            }
            let recover = ctx
                .crash_guard
                .lock()
                .is_ok_and(|mut guard| guard.should_recover(std::time::Instant::now()));
            eprintln!("[visor] el motor web ha terminado ({reason:?}); recargar: {recover}");
            if recover {
                ctx.recovered.store(true, Ordering::Relaxed);
                view.reload();
            } else {
                use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
                app.dialog()
                    .message("El motor web se ha cerrado varias veces seguidas. Cierra la ventana y vuelve a abrir Visor Universal.")
                    .title("Visor Universal")
                    .kind(MessageDialogKind::Error)
                    .show(|_| {});
            }
        });
    })
}

/// Rutas donde buscar plugins integrados (por orden de prioridad).
/// `resource_dir` es la carpeta de recursos de Tauri: junto al ejecutable en Windows y
/// en la instalación portátil, `/usr/lib/<producto>/` en los paquetes `.deb`/`.rpm`
/// y la equivalente dentro de un AppImage.
fn bundled_search_dirs(resource_dir: Option<PathBuf>) -> Vec<PathBuf> {
    let mut v = Vec::new();
    if let Some(exe_dir) = std::env::current_exe().ok().and_then(|p| p.parent().map(PathBuf::from)) {
        v.push(exe_dir.join("bundled-plugins"));
    }
    if let Some(res) = resource_dir {
        let dir = res.join("bundled-plugins");
        if !v.contains(&dir) {
            v.push(dir);
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        v.push(cwd.join("plugins").join("visor-pdf").join("dist"));
        // `cargo tauri dev` / `cargo run` se ejecutan desde src-tauri/
        v.push(cwd.join("..").join("plugins").join("visor-pdf").join("dist"));
    }
    v.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("plugins").join("visor-pdf").join("dist"));
    if let Ok(cwd) = std::env::current_dir() {
        v.push(cwd.join("dist-plugins"));
    }
    v.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("dist-plugins"));
    v
}

const NEW_WINDOW_FLAG: &str = "--new-window";

fn single_instance_enabled() -> bool {
    let new_window = std::env::args_os()
        .skip(1)
        .take_while(|arg| arg != "--")
        .any(|arg| arg == NEW_WINDOW_FLAG);
    let custom_data = std::env::var_os("UV_DATA_DIR").is_some_and(|v| !v.is_empty());
    !new_window && !custom_data
}

/// Segunda instancia lanzada (p. ej. «Abrir con» desde el Explorador): traer la
/// ventana principal al frente y pedir a la UI que abra los archivos recibidos.
fn on_second_instance(app: &tauri::AppHandle, argv: Vec<String>, cwd: String) {
    use tauri::{Emitter, Manager};
    let paths = files_from_argv(&argv, Path::new(&cwd));
    if let Some(w) = app.get_webview_window("main") {
        if w.is_minimized().unwrap_or(false) {
            let _ = w.unminimize();
        }
        let _ = w.show();
        let _ = w.set_focus();
    }
    // Con la UI arrancando o recargándose nadie escucha el evento: se entregan al arrancar.
    let ctx = app.state::<AppCtx>();
    if !ctx.ui_ready.load(Ordering::Relaxed) {
        if let Ok(mut pending) = ctx.launch_args.lock() {
            pending.extend(paths);
        }
        return;
    }
    if let Err(e) = app.emit("visor://open-files", &paths) {
        eprintln!("[visor] no se pudo emitir visor://open-files: {e}");
    }
}

/// Archivos existentes de un `argv` completo (el primero es el ejecutable); las rutas
/// relativas se resuelven respecto a `cwd` de la instancia que las recibió.
fn files_from_argv(argv: impl IntoIterator<Item = impl AsRef<OsStr>>, cwd: &Path) -> Vec<String> {
    let mut options = true;
    argv.into_iter()
        .skip(1)
        .filter_map(|arg| {
            let arg = arg.as_ref();
            if options && arg == "--" {
                options = false;
                return None;
            }
            if options && arg.as_encoded_bytes().starts_with(b"-") && arg != "-" {
                return None;
            }
            let path = argument_path(arg)?;
            Some(if path.is_absolute() { path } else { cwd.join(path) })
        })
        .filter(|path| path.is_file())
        .filter_map(|path| std::path::absolute(path).ok())
        .map(|path| path.to_string_lossy().into_owned())
        .collect()
}

fn argument_path(arg: &OsStr) -> Option<PathBuf> {
    if let Some(raw) = arg.to_str() {
        if let Some((scheme, _)) = raw.split_once("://").filter(|(scheme, _)| {
            scheme.starts_with(|c: char| c.is_ascii_alphabetic())
                && scheme.bytes().all(|c| c.is_ascii_alphanumeric() || b"+.-".contains(&c))
        }) {
            if !scheme.eq_ignore_ascii_case("file") {
                return None;
            }
            let url = tauri::Url::parse(raw).ok()?;
            if url.host_str().is_some_and(|host| !host.eq_ignore_ascii_case("localhost")) {
                return None;
            }
            return url.to_file_path().ok();
        }
    }
    Some(PathBuf::from(arg))
}

fn collect_launch_args() -> Vec<String> {
    files_from_argv(std::env::args_os(), &std::env::current_dir().unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn argv_de_segunda_instancia() {
        let t = tempfile::tempdir().unwrap();
        std::fs::write(t.path().join("a.png"), b"x").unwrap();
        std::fs::create_dir(t.path().join("sub")).unwrap();
        std::fs::write(t.path().join("sub").join("b.md"), b"x").unwrap();
        let abs = t.path().join("sub").join("b.md").to_string_lossy().into_owned();
        let argv: Vec<String> = ["visor-universal.exe", "a.png", "--new-window", &abs, "no-existe.txt", "sub"]
            .iter().map(|s| s.to_string()).collect();
        let got = files_from_argv(&argv, t.path());
        assert_eq!(got, vec![t.path().join("a.png").to_string_lossy().into_owned(), abs]);
    }

    #[test]
    fn argv_acepta_uris_locales_y_fin_de_opciones() {
        let directory = tempfile::tempdir().unwrap();
        let local = directory.path().join("con espacios ñ #.pdf");
        let flag_filename = directory.path().join("--new-window");
        std::fs::write(&local, b"pdf").unwrap();
        std::fs::write(&flag_filename, b"pdf").unwrap();
        std::fs::write(directory.path().join("-x"), b"argumento antes de --").unwrap();

        let uri = tauri::Url::from_file_path(&local).unwrap();
        let localhost_uri = uri.as_str().replacen("file://", "file://localhost", 1);
        let remote_uri = uri.as_str().replacen("file://", "file://otro-host", 1);
        let argv = [
            "visor-universal",
            "--new-window",
            "-x",
            uri.as_str(),
            &localhost_uri,
            &remote_uri,
            "smb://otro-host/documento.pdf",
            "https://example.com/documento.pdf",
            "--",
            "--new-window",
        ];

        assert_eq!(
            files_from_argv(argv, directory.path()),
            [local.to_string_lossy(), local.to_string_lossy(), flag_filename.to_string_lossy()]
        );
    }
}
