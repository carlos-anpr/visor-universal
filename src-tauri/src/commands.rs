//! Comandos IPC (ARCHITECTURE.md §4). Todos son `async` para no bloquear el
//! hilo principal de la UI; el trabajo de disco y los diálogos van a
//! `spawn_blocking`.

use base64::Engine;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

use plugin_core::{backend_host, InstalledPluginInfo};

use crate::fsio;
use crate::state::{AppCtx, AppState};

type CmdResult<T> = Result<T, String>;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileFilter {
    pub name: String,
    pub extensions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileMeta {
    pub path: String,
    pub name: String,
    pub extension: String,
    pub size: u64,
    pub modified_ms: u64,
}

async fn blocking<T, F>(f: F) -> CmdResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> CmdResult<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| format!("Error interno: {e}"))?
}

fn path_to_string(p: tauri_plugin_dialog::FilePath) -> CmdResult<String> {
    p.into_path()
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|e| format!("Ruta no válida: {e}"))
}

fn clean_exts(exts: &[String]) -> Vec<String> {
    exts.iter()
        .map(|e| plugin_core::normalize_extension(e))
        .filter(|e| !e.is_empty())
        .collect()
}

fn dialog_extension(extension: &str) -> String {
    #[cfg(target_os = "linux")]
    {
        let mut pattern = String::new();
        for ch in extension.chars() {
            if ch.is_ascii_alphabetic() {
                pattern.push('[');
                pattern.push(ch.to_ascii_lowercase());
                pattern.push(ch.to_ascii_uppercase());
                pattern.push(']');
            } else {
                pattern.push(ch);
            }
        }
        pattern
    }
    #[cfg(not(target_os = "linux"))]
    extension.to_owned()
}

fn apply_filters<R: tauri::Runtime>(
    mut b: tauri_plugin_dialog::FileDialogBuilder<R>,
    filters: &[FileFilter],
) -> tauri_plugin_dialog::FileDialogBuilder<R> {
    for f in filters {
        let exts: Vec<_> = clean_exts(&f.extensions)
            .into_iter()
            .map(|extension| dialog_extension(&extension))
            .collect();
        if exts.is_empty() {
            continue;
        }
        let refs: Vec<&str> = exts.iter().map(String::as_str).collect();
        b = b.add_filter(f.name.clone(), &refs);
    }
    b
}

// ---------------- Diálogos ----------------

#[tauri::command]
pub async fn open_file_dialog(window: WebviewWindow, filters: Option<Vec<FileFilter>>) -> CmdResult<Option<String>> {
    let filters = filters.unwrap_or_default();
    blocking(move || {
        let b = window.dialog().file().set_title("Abrir documento").set_parent(&window);
        let b = apply_filters(b, &filters);
        b.blocking_pick_file().map(path_to_string).transpose()
    })
    .await
}

#[tauri::command]
pub async fn save_file_dialog(
    window: WebviewWindow,
    default_name: Option<String>,
    filters: Option<Vec<FileFilter>>,
) -> CmdResult<Option<String>> {
    let filters = filters.unwrap_or_default();
    blocking(move || {
        let mut b = window.dialog().file().set_title("Guardar como").set_parent(&window);
        if let Some(name) = default_name.filter(|n| !n.trim().is_empty()) {
            // Puede venir una ruta completa: separar carpeta y nombre.
            let p = PathBuf::from(&name);
            if let (Some(dir), Some(file)) = (p.parent(), p.file_name()) {
                if dir.is_dir() {
                    b = b.set_directory(dir);
                }
                b = b.set_file_name(file.to_string_lossy());
            } else {
                b = b.set_file_name(name);
            }
        }
        let b = apply_filters(b, &filters);
        b.blocking_save_file().map(path_to_string).transpose()
    })
    .await
}

#[tauri::command]
pub async fn open_plugin_package_dialog(window: WebviewWindow) -> CmdResult<Option<String>> {
    blocking(move || {
        let dialog = window.dialog().file().set_title("Instalar plugin desde paquete").set_parent(&window);
        apply_filters(dialog, &[FileFilter {
            name: "Plugin de Visor Universal".into(),
            extensions: vec!["uvplugin".into(), "zip".into()],
        }])
            .blocking_pick_file()
            .map(path_to_string)
            .transpose()
    })
    .await
}

#[tauri::command]
pub async fn open_plugin_folder_dialog(window: WebviewWindow) -> CmdResult<Option<String>> {
    blocking(move || {
        let picked = window
            .dialog()
            .file()
            .set_title("Seleccionar carpeta del plugin (con manifest.json)")
            .set_parent(&window)
            .blocking_pick_folder()
            .map(path_to_string)
            .transpose()?;
        if let Some(dir) = &picked {
            if !Path::new(dir).join(plugin_core::MANIFEST_FILE).is_file() {
                return Err("La carpeta seleccionada no contiene manifest.json".into());
            }
        }
        Ok(picked)
    })
    .await
}

#[tauri::command]
pub async fn open_folder_dialog(app: AppHandle, title: Option<String>) -> CmdResult<Option<String>> {
    blocking(move || {
        app.dialog()
            .file()
            .set_title(title.as_deref().unwrap_or("Seleccionar carpeta"))
            .blocking_pick_folder()
            .map(path_to_string)
            .transpose()
    })
    .await
}

// ---------------- Archivos comprimidos ----------------

#[tauri::command]
pub async fn archive_list(path: String) -> CmdResult<crate::archive::ArchiveListing> {
    blocking(move || crate::archive::list_archive(Path::new(&path))).await
}

#[tauri::command]
pub async fn archive_extract_entry_temp(archive_path: String, entry_path: String) -> CmdResult<String> {
    blocking(move || crate::archive::extract_entry_temp(Path::new(&archive_path), &entry_path)).await
}

#[tauri::command]
pub async fn archive_extract_entry_to(archive_path: String, entry_path: String, dest_path: String) -> CmdResult<String> {
    blocking(move || crate::archive::extract_entry_to(Path::new(&archive_path), &entry_path, Path::new(&dest_path))).await
}

#[tauri::command]
pub async fn archive_extract_all(archive_path: String, dest_dir: String) -> CmdResult<crate::archive::ArchiveExtractResult> {
    blocking(move || crate::archive::extract_all(Path::new(&archive_path), Path::new(&dest_dir))).await
}

// ---------------- Archivos ----------------

#[tauri::command]
pub async fn read_file_bytes(path: String) -> CmdResult<tauri::ipc::Response> {
    blocking(move || {
        let p = PathBuf::from(&path);
        if !p.is_file() {
            return Err(format!("No existe el archivo «{path}»"));
        }
        std::fs::read(&p)
            .map(tauri::ipc::Response::new)
            .map_err(|e| format!("No se pudo leer «{path}»: {e}"))
    })
    .await
}

#[tauri::command]
pub async fn write_file_base64(path: String, base64_data: String) -> CmdResult<()> {
    blocking(move || {
        if path.trim().is_empty() {
            return Err("Ruta de destino vacía".into());
        }
        // Acepta también data URLs ("data:application/pdf;base64,....").
        let b64 = match base64_data.find("base64,") {
            Some(i) if base64_data.starts_with("data:") => &base64_data[i + 7..],
            _ => base64_data.as_str(),
        };
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(b64.trim())
            .map_err(|e| format!("Datos base64 inválidos: {e}"))?;
        fsio::write_atomic(Path::new(&path), &bytes).map_err(|e| format!("No se pudo guardar «{path}»: {e}"))
    })
    .await
}

#[tauri::command]
pub async fn get_file_metadata(path: String) -> CmdResult<FileMeta> {
    blocking(move || {
        let p = PathBuf::from(&path);
        let m = std::fs::metadata(&p).map_err(|e| format!("No se pudo acceder a «{path}»: {e}"))?;
        if !m.is_file() {
            return Err(format!("«{path}» no es un archivo"));
        }
        let modified_ms = m
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        Ok(FileMeta {
            name: p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
            extension: p
                .extension()
                .map(|e| e.to_string_lossy().to_ascii_lowercase())
                .unwrap_or_default(),
            size: m.len(),
            modified_ms,
            path,
        })
    })
    .await
}

// ---------------- Plugins ----------------

fn with_registry<T, F>(app: &AppHandle, f: F) -> CmdResult<T>
where
    F: FnOnce(&plugin_core::PluginRegistry) -> plugin_core::Result<T>,
{
    let ctx = app.state::<AppCtx>();
    let reg = ctx.registry.lock().map_err(|_| "Registro de plugins bloqueado".to_string())?;
    f(&reg).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_plugins(app: AppHandle) -> CmdResult<Vec<InstalledPluginInfo>> {
    app.state::<AppCtx>().ui_ready.store(true, Ordering::Relaxed);
    blocking(move || with_registry(&app, |r| r.list_plugins())).await
}

#[tauri::command]
pub async fn resolve_plugin_for_path(app: AppHandle, path: String) -> CmdResult<Option<InstalledPluginInfo>> {
    blocking(move || with_registry(&app, |r| r.resolve_for_path(&path))).await
}

#[tauri::command]
pub async fn install_plugin_package(app: AppHandle, package_path: String) -> CmdResult<InstalledPluginInfo> {
    blocking(move || with_registry(&app, |r| r.install_from_zip(&package_path))).await
}

#[tauri::command]
pub async fn install_plugin_dir(app: AppHandle, dir_path: String) -> CmdResult<InstalledPluginInfo> {
    blocking(move || with_registry(&app, |r| r.install_from_dir(&dir_path))).await
}

#[tauri::command]
pub async fn uninstall_plugin(app: AppHandle, plugin_id: String) -> CmdResult<()> {
    blocking(move || with_registry(&app, |r| r.uninstall(&plugin_id))).await
}

#[tauri::command]
pub async fn set_plugin_enabled(app: AppHandle, plugin_id: String, enabled: bool) -> CmdResult<InstalledPluginInfo> {
    blocking(move || with_registry(&app, |r| r.set_enabled(&plugin_id, enabled))).await
}

#[tauri::command]
pub async fn invoke_plugin_backend(
    app: AppHandle,
    plugin_id: String,
    method: String,
    params: Option<serde_json::Value>,
) -> CmdResult<serde_json::Value> {
    blocking(move || {
        // Solo se bloquea el registro para leer la info; la llamada corre sin bloqueo.
        let info = with_registry(&app, |r| r.get_plugin(&plugin_id))?;
        if !info.enabled {
            return Err(format!("El plugin «{plugin_id}» está desactivado"));
        }
        backend_host::invoke_backend(
            Path::new(&info.install_dir),
            &info.manifest,
            &method,
            params.unwrap_or(serde_json::Value::Null),
            backend_host::DEFAULT_TIMEOUT,
        )
        .map_err(|e| e.to_string())
    })
    .await
}

// ---------------- Sesión y App ----------------

#[tauri::command]
pub async fn get_app_state(app: AppHandle) -> CmdResult<AppState> {
    app.state::<AppCtx>().ui_ready.store(true, Ordering::Relaxed);
    blocking(move || {
        let ctx = app.state::<AppCtx>();
        let _g = ctx.state_lock.lock().map_err(|_| "Estado bloqueado".to_string())?;
        Ok(std::fs::read(ctx.app_state_path())
            .ok()
            .and_then(|b| serde_json::from_slice::<AppState>(&b).ok())
            .unwrap_or_default())
    })
    .await
}

#[tauri::command]
pub async fn save_app_state(app: AppHandle, state: AppState) -> CmdResult<()> {
    blocking(move || {
        let ctx = app.state::<AppCtx>();
        let _g = ctx.state_lock.lock().map_err(|_| "Estado bloqueado".to_string())?;
        let path = ctx.app_state_path();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let data = serde_json::to_vec_pretty(&state).map_err(|e| e.to_string())?;
        fsio::write_atomic(&path, &data).map_err(|e| format!("No se pudo guardar la sesión: {e}"))
    })
    .await
}

#[tauri::command]
pub async fn get_launch_args(ctx: State<'_, AppCtx>) -> CmdResult<Vec<String>> {
    let mut pending = ctx.launch_args.lock().map_err(|_| "Argumentos bloqueados".to_string())?;
    Ok(std::mem::take(&mut *pending))
}

/// `true` una sola vez tras recargar la UI por una caída del motor web.
#[tauri::command]
pub fn take_recovery_notice(ctx: State<'_, AppCtx>) -> bool {
    ctx.recovered.swap(false, Ordering::Relaxed)
}

/// La UI ha recibido `visor://close-requested`: está viva y gestiona el cierre.
#[tauri::command]
pub fn acknowledge_close_request(ctx: State<'_, AppCtx>) {
    if let Ok(mut guard) = ctx.close_guard.lock() {
        guard.acknowledge();
    }
}

/// La UI ya resolvió los cambios sin guardar: permitir el cierre y cerrar la ventana.
#[tauri::command]
pub fn confirm_close_window(window: tauri::Window, ctx: State<'_, AppCtx>) -> CmdResult<()> {
    ctx.allow_close.store(true, Ordering::Relaxed);
    window
        .close()
        .map_err(|e| format!("No se pudo cerrar la ventana: {e}"))
}

#[tauri::command]
pub fn get_platform() -> String {
    std::env::consts::OS.to_owned()
}

fn parse_external_url(raw: &str) -> CmdResult<tauri::Url> {
    let invalid = || "Solo se admiten URL http://, https:// y mailto: válidas.".to_owned();
    if raw.chars().any(|c| c.is_control() || c.is_whitespace() || c == '\\') {
        return Err(invalid());
    }
    let url = tauri::Url::parse(raw).map_err(|_| invalid())?;
    let valid = match url.scheme() {
        "http" | "https" => raw.split_once("://").is_some_and(|(scheme, address)| {
            scheme.eq_ignore_ascii_case(url.scheme()) && !address.starts_with('/')
        }) && url.has_host(),
        "mailto" => !url.has_authority(),
        _ => false,
    };
    if valid {
        Ok(url)
    } else {
        Err(invalid())
    }
}

#[tauri::command]
pub async fn open_external_url(url: String) -> CmdResult<()> {
    let url = parse_external_url(&url)?;
    blocking(move || {
        #[cfg(target_os = "linux")]
        let mut opener = std::process::Command::new("xdg-open");
        #[cfg(target_os = "macos")]
        let mut opener = std::process::Command::new("open");
        #[cfg(windows)]
        let mut opener = {
            let mut command = std::process::Command::new("rundll32.exe");
            command.arg("url.dll,FileProtocolHandler");
            command
        };
        #[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
        return Err("Abrir enlaces no está disponible en este sistema.".into());

        #[cfg(any(target_os = "linux", target_os = "macos", windows))]
        match opener.arg(url.as_str()).status() {
            Ok(status) if status.success() => Ok(()),
            result => {
                eprintln!("[visor] no se pudo abrir la URL: {result:?}");
                Err("No se pudo abrir el enlace con la aplicación predeterminada.".into())
            }
        }
    })
    .await
}

#[tauri::command]
pub fn set_window_theme(window: tauri::Window, theme: String) -> CmdResult<()> {
    let target = match theme.as_str() {
        "dark" => Some(tauri::Theme::Dark),
        "light" => Some(tauri::Theme::Light),
        // "system" y los valores antiguos no reconocidos siguen la preferencia del sistema.
        _ => None,
    };
    window
        .set_theme(target)
        .map_err(|e| format!("No se pudo aplicar el tema de la ventana: {e}"))
}

// ---------------- Carpeta y documentos nuevos ----------------

/// Compara nombres en orden natural e insensible a mayúsculas
/// (`foto2.png` < `foto10.png`).
fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    let (a_low, b_low) = (a.to_lowercase(), b.to_lowercase());
    let (mut ai, mut bi) = (a_low.chars().peekable(), b_low.chars().peekable());
    loop {
        match (ai.peek().copied(), bi.peek().copied()) {
            (None, None) => break,
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (Some(ca), Some(cb)) if ca.is_ascii_digit() && cb.is_ascii_digit() => {
                let take_num = |it: &mut std::iter::Peekable<std::str::Chars<'_>>| {
                    let mut s = String::new();
                    while let Some(c) = it.peek().copied().filter(char::is_ascii_digit) {
                        s.push(c);
                        it.next();
                    }
                    s
                };
                let (na, nb) = (take_num(&mut ai), take_num(&mut bi));
                let (ta, tb) = (na.trim_start_matches('0'), nb.trim_start_matches('0'));
                let ord = ta.len().cmp(&tb.len()).then_with(|| ta.cmp(tb)).then_with(|| na.len().cmp(&nb.len()));
                if ord != Ordering::Equal {
                    return ord;
                }
            }
            (Some(ca), Some(cb)) => {
                if ca != cb {
                    return ca.cmp(&cb);
                }
                ai.next();
                bi.next();
            }
        }
    }
    // Desempate estable cuando solo difieren mayúsculas/minúsculas.
    a.cmp(b)
}

fn sibling_files(path: &Path, extensions: &[String]) -> CmdResult<Vec<String>> {
    let dir = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .ok_or_else(|| format!("«{}» no tiene carpeta padre", path.display()))?;
    let wanted = clean_exts(extensions);
    let entries = std::fs::read_dir(dir).map_err(|e| format!("No se pudo leer la carpeta «{}»: {e}", dir.display()))?;
    let mut files: Vec<(String, PathBuf)> = entries
        .filter_map(Result::ok)
        .filter(|e| e.file_type().map(|t| t.is_file()).unwrap_or(false) || e.path().is_file())
        .map(|e| e.path())
        .filter(|p| {
            wanted.is_empty()
                || p.extension()
                    .map(|x| wanted.contains(&x.to_string_lossy().to_ascii_lowercase()))
                    .unwrap_or(false)
        })
        .map(|p| (p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), p))
        .collect();
    files.sort_by(|a, b| natural_cmp(&a.0, &b.0));
    Ok(files
        .into_iter()
        .map(|(_, p)| std::path::absolute(&p).unwrap_or(p).to_string_lossy().into_owned())
        .collect())
}

#[tauri::command]
pub async fn list_sibling_files(path: String, extensions: Vec<String>) -> CmdResult<Vec<String>> {
    blocking(move || sibling_files(Path::new(&path), &extensions)).await
}

/// Fuentes TrueType/OpenType de `root/<familia>` para las familias pedidas. Un nombre con
/// separadores o `..` no puede salir de `root`: se compara con las carpetas que existen.
fn fonts_in(root: &Path, families: &[String]) -> std::collections::HashMap<String, Vec<String>> {
    let mut found = std::collections::HashMap::new();
    let Ok(dirs) = std::fs::read_dir(root) else {
        return found;
    };
    for dir in dirs.filter_map(Result::ok).filter(|d| d.path().is_dir()) {
        let folder = dir.file_name().to_string_lossy().to_lowercase();
        let Some(family) = families.iter().find(|f| f.to_lowercase() == folder) else {
            continue;
        };
        let mut files: Vec<String> = std::fs::read_dir(dir.path())
            .into_iter()
            .flatten()
            .filter_map(Result::ok)
            .map(|e| e.path())
            .filter(|p| {
                p.is_file()
                    && p.extension()
                        .is_some_and(|x| x.eq_ignore_ascii_case("ttf") || x.eq_ignore_ascii_case("otf"))
            })
            .map(|p| p.to_string_lossy().into_owned())
            .collect();
        files.sort();
        if !files.is_empty() {
            found.insert(family.clone(), files);
        }
    }
    found
}

/// Fuentes en la nube de Microsoft 365 que Office ya descargó en este equipo (solo lectura).
#[tauri::command]
pub async fn office_fonts(families: Vec<String>) -> CmdResult<std::collections::HashMap<String, Vec<String>>> {
    blocking(move || {
        let root = std::env::var_os("LOCALAPPDATA")
            .map(|dir| PathBuf::from(dir).join("Microsoft/FontCache/4/CloudFonts"));
        Ok(root.map(|dir| fonts_in(&dir, &families)).unwrap_or_default())
    })
    .await
}

/// Maqueta un `.docx` con el motor de Word nativo y devuelve sus páginas en JSON.
/// Recibe los bytes en crudo; la cabecera `prefix` identifica los marcadores del visor.
#[tauri::command]
pub async fn word_layout(request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("se esperaban los bytes del documento".into());
    };
    let bytes = bytes.clone();
    let prefix = request.headers().get("prefix").and_then(|v| v.to_str().ok()).unwrap_or_default().to_string();
    tauri::async_runtime::spawn_blocking(move || uv_word::layout_json(bytes, prefix))
        .await
        .map_err(|e| e.to_string())?
        .map(|json| tauri::ipc::Response::new(json.into_bytes()))
}

/// Abre la carpeta física del archivo en el explorador del sistema (seleccionando el archivo si existe).
#[tauri::command]
pub async fn open_file_location(path: String) -> CmdResult<()> {
    blocking(move || {
        let trimmed = path.trim();
        if trimmed.is_empty() {
            return Err("Ruta de archivo vacía.".to_string());
        }
        let target = PathBuf::from(trimmed);
        let abs = std::path::absolute(&target).unwrap_or(target);

        let (select_file, existing_dir) = if abs.is_file() {
            (true, abs.parent().map(Path::to_path_buf))
        } else if abs.is_dir() {
            (false, Some(abs.clone()))
        } else {
            let parent = abs.parent().filter(|p| p.is_dir()).map(Path::to_path_buf);
            (false, parent)
        };

        let dir = existing_dir
            .ok_or_else(|| format!("No se encontró la carpeta de «{}».", abs.display()))?;

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            let mut cmd = std::process::Command::new("explorer.exe");
            if select_file {
                let win_path = abs.to_string_lossy().replace('/', "\\");
                cmd.raw_arg(format!("/select,\"{}\"", win_path.replace('"', "")));
            } else {
                let win_dir = dir.to_string_lossy().replace('/', "\\");
                cmd.arg(win_dir);
            }
            cmd.spawn()
                .map_err(|e| format!("No se pudo abrir el Explorador de archivos: {e}"))?;
        }

        #[cfg(target_os = "macos")]
        {
            let mut cmd = std::process::Command::new("open");
            if select_file {
                cmd.arg("-R").arg(&abs);
            } else {
                cmd.arg(&dir);
            }
            cmd.spawn()
                .map_err(|e| format!("No se pudo abrir Finder: {e}"))?;
        }

        #[cfg(all(unix, not(target_os = "macos")))]
        {
            // Primero el estándar freedesktop `FileManager1.ShowItems` (Nautilus, Dolphin,
            // Nemo, Caja, Thunar…), que abre la carpeta con el archivo seleccionado.
            // Si no hay gestor que lo implemente, `xdg-open` de la carpeta.
            let shown = std::process::Command::new("gdbus")
                .args([
                    "call", "--session", "--timeout", "5",
                    "--dest", "org.freedesktop.FileManager1",
                    "--object-path", "/org/freedesktop/FileManager1",
                    "--method", if select_file { "org.freedesktop.FileManager1.ShowItems" } else { "org.freedesktop.FileManager1.ShowFolders" },
                ])
                .arg(format!("['{}']", crate::clipboard::file_uri(if select_file { &abs } else { &dir })))
                .arg("")
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status()
                .is_ok_and(|s| s.success());
            if !shown {
                std::process::Command::new("xdg-open")
                    .arg(&dir)
                    .stdout(std::process::Stdio::null())
                    .stderr(std::process::Stdio::null())
                    .spawn()
                    .map_err(|e| format!("No se pudo abrir el gestor de archivos: {e}"))?;
            }
        }

        Ok(())
    })
    .await
}

/* ------------------------------------------------------------------ */
/* Compartición LAN bajo demanda (plugin `visor-share`)                */
/* ------------------------------------------------------------------ */

#[tauri::command]
pub async fn share_get_status(app: AppHandle) -> CmdResult<crate::share::ShareStatus> {
    blocking(move || app.state::<AppCtx>().share.get_status()).await
}

#[tauri::command]
pub async fn share_start_pairing(app: AppHandle) -> CmdResult<crate::share::ShareStatus> {
    blocking(move || app.state::<AppCtx>().share.start_pairing()).await
}

#[tauri::command]
pub async fn share_stop_server(app: AppHandle) -> CmdResult<crate::share::ShareStatus> {
    blocking(move || app.state::<AppCtx>().share.stop_server()).await
}

#[tauri::command]
pub async fn share_send_file(
    app: AppHandle,
    device_id: String,
    file_path: String,
) -> CmdResult<crate::share::ShareSendResult> {
    blocking(move || app.state::<AppCtx>().share.send_file(&device_id, &file_path)).await
}

#[tauri::command]
pub async fn share_send_note(
    app: AppHandle,
    device_id: Option<String>,
    text: String,
) -> CmdResult<crate::share::SharedNote> {
    blocking(move || app.state::<AppCtx>().share.send_note(device_id, text)).await
}

#[tauri::command]
pub async fn share_get_notes(app: AppHandle) -> CmdResult<Vec<crate::share::SharedNote>> {
    blocking(move || app.state::<AppCtx>().share.get_notes()).await
}

#[tauri::command]
pub async fn share_quick_qr(
    app: AppHandle,
    file_path: String,
) -> CmdResult<crate::share::QuickQrResult> {
    blocking(move || app.state::<AppCtx>().share.create_quick_qr(&file_path)).await
}

#[tauri::command]
pub async fn share_rename_device(
    app: AppHandle,
    device_id: String,
    name: String,
) -> CmdResult<crate::share::ShareStatus> {
    blocking(move || app.state::<AppCtx>().share.rename_device(&device_id, &name)).await
}

#[tauri::command]
pub async fn share_remove_device(
    app: AppHandle,
    device_id: String,
) -> CmdResult<crate::share::ShareStatus> {
    blocking(move || app.state::<AppCtx>().share.remove_device(&device_id)).await
}

const HTML_TEMPLATE: &str = "<!doctype html>
<html lang=\"es\">
<head>
  <meta charset=\"utf-8\">
  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">
  <title>Nuevo documento</title>
  <style>
    :root { color-scheme: light dark; }
    body { font-family: system-ui, sans-serif; max-width: 72ch; margin: 3rem auto; padding: 0 1rem; line-height: 1.6; }
  </style>
</head>
<body>
  <h1>Nuevo documento</h1>
  <p>Empieza a escribir aquí…</p>
</body>
</html>
";

const XML_DECL: &str = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n";

fn zip_package(parts: &[(&str, String)]) -> CmdResult<Vec<u8>> {
    use std::io::Write;
    let mut z = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for (name, body) in parts {
        z.start_file(*name, opts).map_err(|e| e.to_string())?;
        z.write_all(body.as_bytes()).map_err(|e| e.to_string())?;
    }
    Ok(z.finish().map_err(|e| e.to_string())?.into_inner())
}

fn docx_template() -> CmdResult<Vec<u8>> {
    const W: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    const R: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const PR: &str = "http://schemas.openxmlformats.org/package/2006/relationships";
    zip_package(&[
        ("[Content_Types].xml", format!("{XML_DECL}<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">\
<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>\
<Default Extension=\"xml\" ContentType=\"application/xml\"/>\
<Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/>\
<Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/>\
</Types>")),
        ("_rels/.rels", format!("{XML_DECL}<Relationships xmlns=\"{PR}\">\
<Relationship Id=\"rId1\" Type=\"{R}/officeDocument\" Target=\"word/document.xml\"/>\
</Relationships>")),
        ("word/_rels/document.xml.rels", format!("{XML_DECL}<Relationships xmlns=\"{PR}\">\
<Relationship Id=\"rId1\" Type=\"{R}/styles\" Target=\"styles.xml\"/>\
</Relationships>")),
        ("word/document.xml", format!("{XML_DECL}<w:document xmlns:w=\"{W}\" xmlns:r=\"{R}\"><w:body>\
<w:p><w:pPr><w:pStyle w:val=\"Normal\"/></w:pPr></w:p>\
<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/>\
<w:pgMar w:top=\"1417\" w:right=\"1701\" w:bottom=\"1417\" w:left=\"1701\" w:header=\"708\" w:footer=\"708\" w:gutter=\"0\"/></w:sectPr>\
</w:body></w:document>")),
        ("word/styles.xml", format!("{XML_DECL}<w:styles xmlns:w=\"{W}\">\
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii=\"Calibri\" w:hAnsi=\"Calibri\" w:eastAsia=\"Calibri\" w:cs=\"Calibri\"/>\
<w:sz w:val=\"22\"/><w:szCs w:val=\"22\"/><w:lang w:val=\"es-ES\"/></w:rPr></w:rPrDefault>\
<w:pPrDefault><w:pPr><w:spacing w:after=\"160\" w:line=\"259\" w:lineRule=\"auto\"/></w:pPr></w:pPrDefault></w:docDefaults>\
<w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/><w:qFormat/></w:style>\
<w:style w:type=\"paragraph\" w:styleId=\"Heading1\"><w:name w:val=\"heading 1\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:qFormat/>\
<w:pPr><w:keepNext/><w:spacing w:before=\"240\" w:after=\"120\"/><w:outlineLvl w:val=\"0\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"32\"/><w:szCs w:val=\"32\"/></w:rPr></w:style>\
</w:styles>")),
    ])
}

fn xlsx_template() -> CmdResult<Vec<u8>> {
    const S: &str = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    const R: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const PR: &str = "http://schemas.openxmlformats.org/package/2006/relationships";
    zip_package(&[
        ("[Content_Types].xml", format!("{XML_DECL}<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">\
<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>\
<Default Extension=\"xml\" ContentType=\"application/xml\"/>\
<Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/>\
<Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>\
<Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/>\
</Types>")),
        ("_rels/.rels", format!("{XML_DECL}<Relationships xmlns=\"{PR}\">\
<Relationship Id=\"rId1\" Type=\"{R}/officeDocument\" Target=\"xl/workbook.xml\"/>\
</Relationships>")),
        ("xl/workbook.xml", format!("{XML_DECL}<workbook xmlns=\"{S}\" xmlns:r=\"{R}\">\
<bookViews><workbookView/></bookViews>\
<sheets><sheet name=\"Hoja 1\" sheetId=\"1\" r:id=\"rId1\"/></sheets>\
</workbook>")),
        ("xl/_rels/workbook.xml.rels", format!("{XML_DECL}<Relationships xmlns=\"{PR}\">\
<Relationship Id=\"rId1\" Type=\"{R}/worksheet\" Target=\"worksheets/sheet1.xml\"/>\
<Relationship Id=\"rId2\" Type=\"{R}/styles\" Target=\"styles.xml\"/>\
</Relationships>")),
        ("xl/styles.xml", format!("{XML_DECL}<styleSheet xmlns=\"{S}\">\
<fonts count=\"1\"><font><sz val=\"11\"/><name val=\"Calibri\"/><family val=\"2\"/></font></fonts>\
<fills count=\"2\"><fill><patternFill patternType=\"none\"/></fill><fill><patternFill patternType=\"gray125\"/></fill></fills>\
<borders count=\"1\"><border><left/><right/><top/><bottom/><diagonal/></border></borders>\
<cellStyleXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\"/></cellStyleXfs>\
<cellXfs count=\"1\"><xf numFmtId=\"0\" fontId=\"0\" fillId=\"0\" borderId=\"0\" xfId=\"0\"/></cellXfs>\
<cellStyles count=\"1\"><cellStyle name=\"Normal\" xfId=\"0\" builtinId=\"0\"/></cellStyles>\
</styleSheet>")),
        ("xl/worksheets/sheet1.xml", format!("{XML_DECL}<worksheet xmlns=\"{S}\" xmlns:r=\"{R}\">\
<dimension ref=\"A1\"/><sheetViews><sheetView tabSelected=\"1\" workbookViewId=\"0\"><selection activeCell=\"A1\" sqref=\"A1\"/></sheetView></sheetViews>\
<sheetFormatPr defaultRowHeight=\"15\"/><sheetData/>\
<pageMargins left=\"0.7\" right=\"0.7\" top=\"0.75\" bottom=\"0.75\" header=\"0.3\" footer=\"0.3\"/>\
</worksheet>")),
    ])
}

/// Bytes de la plantilla para un tipo de documento nuevo.
fn new_document_bytes(kind: &str) -> CmdResult<Vec<u8>> {
    Ok(match plugin_core::normalize_extension(kind).as_str() {
        "md" => "# Nuevo documento\n\nEmpieza a escribir aquí…\n".as_bytes().to_vec(),
        "txt" => Vec::new(),
        "json" => b"{\n  \n}\n".to_vec(),
        "html" => HTML_TEMPLATE.as_bytes().to_vec(),
        "docx" => docx_template()?,
        "xlsx" => xlsx_template()?,
        other => return Err(format!("Tipo de documento no soportado: «{other}»")),
    })
}

fn create_document(path: &Path, kind: &str) -> CmdResult<()> {
    if path.as_os_str().is_empty() {
        return Err("Ruta de destino vacía".into());
    }
    let bytes = new_document_bytes(kind)?;
    fsio::write_atomic(path, &bytes).map_err(|e| format!("No se pudo crear «{}»: {e}", path.display()))
}

#[tauri::command]
pub async fn create_new_document(path: String, kind: String) -> CmdResult<()> {
    blocking(move || create_document(Path::new(&path), &kind)).await
}

// ---------------- Portapapeles ----------------

/// Copia una imagen PNG (base64 o data URL) al portapapeles como `CF_DIB` + `"PNG"` +
/// `CF_HDROP`. Devuelve la ruta del archivo que se pegará en el Explorador.
#[tauri::command]
pub async fn copy_image_to_clipboard(
    window: WebviewWindow,
    base64_png: String,
    file_name: Option<String>,
    source_path: Option<String>,
) -> CmdResult<String> {
    #[cfg(windows)]
    let owner = window.hwnd().ok().map(|h| h.0 as isize);
    #[cfg(not(windows))]
    let owner: Option<isize> = None;
    blocking(move || {
        let b64 = match base64_png.find("base64,") {
            Some(i) if base64_png.starts_with("data:") => &base64_png[i + 7..],
            _ => base64_png.as_str(),
        };
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(b64.trim())
            .map_err(|e| format!("Datos base64 inválidos: {e}"))?;
        #[cfg(target_os = "linux")]
        {
            let _ = owner;
            crate::clipboard::copy_image_linux(&window, bytes, file_name.as_deref(), source_path.as_deref())
        }
        #[cfg(not(target_os = "linux"))]
        crate::clipboard::copy_image(&bytes, file_name.as_deref(), source_path.as_deref(), owner)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn protocolos_permitidos_para_enlaces_externos() {
        for url in [
            "https://example.com/a?x=1",
            "HTTP://example.com/",
            "mailto:usuario@example.com?subject=Hola%20mundo",
            "mailto:?subject=Hola",
        ] {
            assert!(parse_external_url(url).is_ok(), "{url}");
        }
        for url in [
            "file:///tmp/documento",
            "javascript:alert(1)",
            "https:example.com",
            "https:///example.com",
            "https://",
            "https://example.com/\n",
            "mailto://example.com",
            "--help",
        ] {
            assert!(parse_external_url(url).is_err(), "{url}");
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn filtros_gtk_aceptan_todas_las_cajas() {
        assert_eq!(dialog_extension("pdf"), "[pP][dD][fF]");
        assert_eq!(dialog_extension("uvplugin"), "[uU][vV][pP][lL][uU][gG][iI][nN]");
        assert_eq!(dialog_extension("7z"), "7[zZ]");
    }

    #[test]
    fn orden_natural_insensible_a_mayusculas() {
        let t = tempfile::tempdir().unwrap();
        for n in ["foto10.png", "Foto2.png", "foto1.PNG", "notas.txt", "b.jpg", "A.jpg", "foto02b.png"] {
            std::fs::write(t.path().join(n), b"x").unwrap();
        }
        std::fs::create_dir(t.path().join("sub.png")).unwrap();
        let anchor = t.path().join("foto1.PNG");
        let names = |v: Vec<String>| -> Vec<String> {
            v.iter()
                .map(|p| Path::new(p).file_name().unwrap().to_string_lossy().into_owned())
                .collect()
        };
        let imgs = sibling_files(&anchor, &[".PNG".into(), "jpg".into()]).unwrap();
        assert!(imgs.iter().all(|p| Path::new(p).is_absolute()));
        assert_eq!(names(imgs), ["A.jpg", "b.jpg", "foto1.PNG", "Foto2.png", "foto02b.png", "foto10.png"]);
        let all = sibling_files(&anchor, &[]).unwrap();
        assert_eq!(all.len(), 7);
        assert_eq!(names(all).last().unwrap(), "notas.txt");
    }

    #[test]
    fn natural_cmp_numeros() {
        let mut v = vec!["x10", "x9", "X1", "x09", "x", "x100a"];
        v.sort_by(|a, b| natural_cmp(a, b));
        assert_eq!(v, ["x", "X1", "x9", "x09", "x10", "x100a"]);
    }

    fn zip_entry(path: &Path, name: &str) -> String {
        let mut z = zip::ZipArchive::new(std::fs::File::open(path).unwrap()).unwrap();
        let mut s = String::new();
        z.by_name(name).unwrap().read_to_string(&mut s).unwrap();
        s
    }

    #[test]
    fn crea_los_seis_tipos() {
        let t = tempfile::tempdir().unwrap();
        let p = |n: &str| t.path().join(n);
        create_document(&p("a.md"), "md").unwrap();
        assert_eq!(std::fs::read_to_string(p("a.md")).unwrap(), "# Nuevo documento\n\nEmpieza a escribir aquí…\n");
        create_document(&p("a.txt"), "TXT").unwrap();
        assert_eq!(std::fs::read(p("a.txt")).unwrap().len(), 0);
        create_document(&p("a.json"), ".json").unwrap();
        assert_eq!(std::fs::read_to_string(p("a.json")).unwrap(), "{\n  \n}\n");
        create_document(&p("a.html"), "html").unwrap();
        let html = std::fs::read_to_string(p("a.html")).unwrap();
        assert!(html.starts_with("<!doctype html>\n<html lang=\"es\">"));

        create_document(&p("a.docx"), "docx").unwrap();
        let mut z = zip::ZipArchive::new(std::fs::File::open(p("a.docx")).unwrap()).unwrap();
        for part in ["[Content_Types].xml", "_rels/.rels", "word/_rels/document.xml.rels", "word/document.xml", "word/styles.xml"] {
            assert!(z.by_name(part).is_ok(), "falta {part}");
        }
        assert!(zip_entry(&p("a.docx"), "word/document.xml").contains("<w:body><w:p>"));

        create_document(&p("a.xlsx"), "xlsx").unwrap();
        let mut z = zip::ZipArchive::new(std::fs::File::open(p("a.xlsx")).unwrap()).unwrap();
        for part in ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml"] {
            assert!(z.by_name(part).is_ok(), "falta {part}");
        }
        assert!(zip_entry(&p("a.xlsx"), "xl/workbook.xml").contains("name=\"Hoja 1\""));

        assert!(create_document(&p("a.exe"), "exe").is_err());
        assert!(!p("a.exe").exists());
    }
}

// ── Rasterizado nativo de PDF (Poppler, solo Linux; ver pdf_native.rs) ──────────

/// Abre un PDF en Poppler. Recibe los bytes en crudo (Uint8Array) y devuelve su id.
#[tauri::command]
pub async fn pdf_native_open(request: tauri::ipc::Request<'_>) -> Result<u64, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("se esperaban los bytes del PDF".into());
    };
    #[cfg(target_os = "linux")]
    {
        let bytes = bytes.clone();
        tauri::async_runtime::spawn_blocking(move || crate::pdf_native::open(bytes))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = bytes;
        Err("motor PDF nativo no disponible en esta plataforma".into())
    }
}

/// Pinta una página (base 0) a `width`×`height` px con un giro extra en grados.
/// Devuelve los píxeles RGBA en crudo (ArrayBuffer en JS).
#[tauri::command]
pub async fn pdf_native_render(
    id: u64,
    page: i32,
    rotation: i32,
    width: i32,
    height: i32,
) -> Result<tauri::ipc::Response, String> {
    #[cfg(target_os = "linux")]
    {
        tauri::async_runtime::spawn_blocking(move || {
            crate::pdf_native::render_page(id, page, rotation, width, height)
        })
        .await
        .map_err(|e| e.to_string())?
        .map(tauri::ipc::Response::new)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (id, page, rotation, width, height);
        Err("motor PDF nativo no disponible en esta plataforma".into())
    }
}

#[tauri::command]
pub fn pdf_native_close(id: u64) {
    #[cfg(target_os = "linux")]
    crate::pdf_native::close(id);
    #[cfg(not(target_os = "linux"))]
    let _ = id;
}
