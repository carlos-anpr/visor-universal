//! Protocolo `uvplugin`: sirve los archivos de los plugins instalados.
//!
//! Formatos aceptados:
//! - `http://uvplugin.localhost/<plugin_id>/<rel_path>` (Windows / WebView2)
//! - `uvplugin://localhost/<plugin_id>/<rel_path>` (Linux / macOS)
//! - `uvplugin://<plugin_id>/<rel_path>`

use std::path::{Path, PathBuf};

use tauri::http::{header, Method, Request, Response, StatusCode, Uri};
use tauri::{Manager, Runtime, UriSchemeContext};

use crate::state::AppCtx;

pub fn handle<R: Runtime>(ctx: UriSchemeContext<'_, R>, req: Request<Vec<u8>>) -> Response<Vec<u8>> {
    if req.method() == Method::OPTIONS {
        return respond(StatusCode::NO_CONTENT, "text/plain; charset=utf-8", Vec::new());
    }
    let Some(app) = ctx.app_handle().try_state::<AppCtx>() else {
        return error(StatusCode::SERVICE_UNAVAILABLE, "El host aún no está listo");
    };
    serve(&app.plugins_dir, req.method(), req.uri())
}

/// Caché para recursos versionados: WebView2/V8 solo conserva en disco su caché de bytecode
/// (CodeCache) entre arranques si la respuesta es reutilizable sin revalidar.
const CACHE_IMMUTABLE: &str = "public, max-age=31536000, immutable";
const CACHE_NO_CACHE: &str = "no-cache";

/// Sirve un recurso de plugin; separado de `handle` para poder probarlo sin Tauri.
fn serve(plugins_dir: &Path, method: &Method, uri: &Uri) -> Response<Vec<u8>> {
    let host = uri.host().unwrap_or("");
    match resolve_file(plugins_dir, host, uri.path()) {
        Ok(file) => match std::fs::read(&file) {
            Ok(bytes) => {
                let cache = cache_control_for(uri.query(), host, uri.path());
                let body = if method == Method::HEAD { Vec::new() } else { bytes };
                respond_with_cache(StatusCode::OK, content_type_for(&file), body, cache)
            }
            Err(e) => error(StatusCode::INTERNAL_SERVER_ERROR, &format!("No se pudo leer el recurso: {e}")),
        },
        Err((status, msg)) => error(status, &msg),
    }
}

/// `Cache-Control` de una respuesta 200 OK: inmutable si la URL lleva versión (`?v=…`) o el
/// recurso es un chunk con hash de contenido (`<plugin>/chunks/…`); `no-cache` en el resto.
fn cache_control_for(query: Option<&str>, host: &str, path: &str) -> &'static str {
    let versioned = query.is_some_and(|q| {
        q.split('&').any(|pair| pair.split_once('=').is_some_and(|(k, v)| k == "v" && !v.is_empty()))
    });
    let mut segments = path.split('/').filter(|s| !s.is_empty());
    let host = host.to_ascii_lowercase();
    if host.is_empty() || host == "localhost" || host == "uvplugin.localhost" {
        segments.next(); // identificador del plugin
    }
    let chunk = segments.next() == Some("chunks") && segments.next().is_some();
    if versioned || chunk {
        CACHE_IMMUTABLE
    } else {
        CACHE_NO_CACHE
    }
}

fn respond(status: StatusCode, ctype: &str, body: Vec<u8>) -> Response<Vec<u8>> {
    respond_with_cache(status, ctype, body, CACHE_NO_CACHE)
}

fn respond_with_cache(status: StatusCode, ctype: &str, body: Vec<u8>, cache: &str) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, ctype)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::ACCESS_CONTROL_ALLOW_METHODS, "GET, HEAD, OPTIONS")
        .header(header::ACCESS_CONTROL_ALLOW_HEADERS, "*")
        .header(header::CACHE_CONTROL, cache)
        .header("X-Content-Type-Options", "nosniff")
        .body(body)
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

fn error(status: StatusCode, msg: &str) -> Response<Vec<u8>> {
    respond(status, "text/plain; charset=utf-8", msg.as_bytes().to_vec())
}

fn percent_decode(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = std::str::from_utf8(b.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// Traduce (host, path) a un archivo dentro de `<plugins_dir>/<id>/`.
pub fn resolve_file(plugins_dir: &Path, host: &str, path: &str) -> Result<PathBuf, (StatusCode, String)> {
    let forbidden = |m: &str| (StatusCode::FORBIDDEN, m.to_string());
    let not_found = |m: String| (StatusCode::NOT_FOUND, m);

    let mut segments: Vec<String> = Vec::new();
    for raw in path.split('/').filter(|s| !s.is_empty()) {
        let seg = percent_decode(raw).ok_or_else(|| forbidden("Codificación de URL inválida"))?;
        segments.push(seg);
    }
    let host = host.to_ascii_lowercase();
    let plugin_id = if host.is_empty() || host == "localhost" || host == "uvplugin.localhost" {
        if segments.is_empty() {
            return Err(forbidden("Falta el identificador del plugin"));
        }
        segments.remove(0)
    } else {
        host
    };
    plugin_core::validate_plugin_id(&plugin_id).map_err(|_| forbidden("Identificador de plugin inválido"))?;
    if segments.is_empty() {
        return Err(not_found("Falta la ruta del recurso".into()));
    }
    let rel = segments.join("/");
    let rel = plugin_core::normalize_relative_path(&rel).map_err(|_| forbidden("Ruta no permitida"))?;

    let plugin_dir = plugins_dir
        .join(&plugin_id)
        .canonicalize()
        .map_err(|_| not_found(format!("El plugin «{plugin_id}» no está instalado")))?;
    let file = plugin_dir
        .join(&rel)
        .canonicalize()
        .map_err(|_| not_found(format!("No existe «{rel}» en el plugin «{plugin_id}»")))?;
    if !file.starts_with(&plugin_dir) {
        return Err(forbidden("Ruta fuera del directorio del plugin"));
    }
    if !file.is_file() {
        return Err(not_found(format!("«{rel}» no es un archivo")));
    }
    Ok(file)
}

pub fn content_type_for(p: &Path) -> &'static str {
    let ext = p
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "js" | "mjs" | "cjs" => "application/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "wasm" => "application/wasm",
        "json" | "map" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "html" | "htm" => "text/html; charset=utf-8",
        "txt" => "text/plain; charset=utf-8",
        _ => "application/octet-stream", // .bcmap, .pfb, ...
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn setup() -> (tempfile::TempDir, PathBuf) {
        let t = tempfile::tempdir().unwrap();
        let pd = t.path().join("plugins");
        fs::create_dir_all(pd.join("visor.pdf/cmaps")).unwrap();
        fs::create_dir_all(pd.join("visor.pdf/chunks")).unwrap();
        fs::write(pd.join("visor.pdf/chunks/worker-3f9a1c.js"), "x").unwrap();
        fs::write(pd.join("visor.pdf/manifest.json"), "{}").unwrap();
        fs::write(pd.join("visor.pdf/viewer.js"), "x").unwrap();
        fs::write(pd.join("visor.pdf/cmaps/a b.bcmap"), "x").unwrap();
        fs::write(t.path().join("secret.txt"), "s").unwrap();
        (t, pd)
    }

    #[test]
    fn formatos_de_url() {
        let (_t, pd) = setup();
        assert!(resolve_file(&pd, "uvplugin.localhost", "/visor.pdf/viewer.js").is_ok());
        assert!(resolve_file(&pd, "localhost", "/visor.pdf/viewer.js").is_ok());
        assert!(resolve_file(&pd, "visor.pdf", "/viewer.js").is_ok());
        assert!(resolve_file(&pd, "uvplugin.localhost", "/visor.pdf/cmaps/a%20b.bcmap").is_ok());
    }

    #[test]
    fn traversal_y_errores() {
        let (_t, pd) = setup();
        let st = |h: &str, p: &str| resolve_file(&pd, h, p).unwrap_err().0;
        assert_eq!(st("uvplugin.localhost", "/visor.pdf/../secret.txt"), StatusCode::FORBIDDEN);
        assert_eq!(st("uvplugin.localhost", "/visor.pdf/%2e%2e/secret.txt"), StatusCode::FORBIDDEN);
        assert_eq!(st("uvplugin.localhost", "/visor.pdf/..%5Csecret.txt"), StatusCode::FORBIDDEN);
        assert_eq!(st("uvplugin.localhost", "/..%2Fsecret.txt"), StatusCode::FORBIDDEN);
        assert_eq!(st("uvplugin.localhost", "/visor.pdf/C:%2Fwindows"), StatusCode::FORBIDDEN);
        assert_eq!(st("uvplugin.localhost", "/visor.pdf/nope.js"), StatusCode::NOT_FOUND);
        assert_eq!(st("uvplugin.localhost", "/otro.plugin/viewer.js"), StatusCode::NOT_FOUND);
        assert_eq!(st("uvplugin.localhost", "/visor.pdf/cmaps"), StatusCode::NOT_FOUND);
    }

    fn cache_of(uri: &str) -> (StatusCode, String) {
        let (_t, pd) = setup();
        let uri: Uri = uri.parse().unwrap();
        let res = serve(&pd, &Method::GET, &uri);
        let cache = res.headers()[header::CACHE_CONTROL].to_str().unwrap().to_string();
        (res.status(), cache)
    }

    #[test]
    fn cache_control_inmutable_para_versionados_y_chunks() {
        let immutable = (StatusCode::OK, CACHE_IMMUTABLE.to_string());
        assert_eq!(CACHE_IMMUTABLE, "public, max-age=31536000, immutable");
        assert_eq!(cache_of("http://uvplugin.localhost/visor.pdf/viewer.js?v=1.0.5&t=0"), immutable);
        assert_eq!(cache_of("http://uvplugin.localhost/visor.pdf/viewer.js?t=0&v=1.0.5"), immutable);
        assert_eq!(cache_of("uvplugin://visor.pdf/viewer.js?v=1.0.5"), immutable);
        assert_eq!(cache_of("http://uvplugin.localhost/visor.pdf/chunks/worker-3f9a1c.js"), immutable);
        assert_eq!(cache_of("uvplugin://localhost/visor.pdf/chunks/worker-3f9a1c.js"), immutable);
        assert_eq!(cache_of("uvplugin://visor.pdf/chunks/worker-3f9a1c.js"), immutable);
        let (_t, pd) = setup();
        let head = serve(&pd, &Method::HEAD, &"http://uvplugin.localhost/visor.pdf/viewer.js?v=1".parse().unwrap());
        assert_eq!(head.headers()[header::CACHE_CONTROL], CACHE_IMMUTABLE);
    }

    #[test]
    fn cache_control_no_cache_en_el_resto() {
        let no_cache = (StatusCode::OK, CACHE_NO_CACHE.to_string());
        assert_eq!(cache_of("http://uvplugin.localhost/visor.pdf/manifest.json"), no_cache);
        assert_eq!(cache_of("http://uvplugin.localhost/visor.pdf/viewer.js?t=0"), no_cache);
        assert_eq!(cache_of("http://uvplugin.localhost/visor.pdf/viewer.js?v="), no_cache);
        assert_eq!(cache_of("http://uvplugin.localhost/visor.pdf/viewer.js?dev=1"), no_cache);
        assert_eq!(cache_of("http://uvplugin.localhost/chunks/viewer.js"), (StatusCode::NOT_FOUND, CACHE_NO_CACHE.into()));
        // Errores: nunca se cachean, aunque la URL lleve versión o apunte a chunks/.
        assert_eq!(cache_of("http://uvplugin.localhost/visor.pdf/nope.js?v=1.0.5"), (StatusCode::NOT_FOUND, CACHE_NO_CACHE.into()));
        assert_eq!(cache_of("http://uvplugin.localhost/visor.pdf/chunks/nope.js"), (StatusCode::NOT_FOUND, CACHE_NO_CACHE.into()));
        assert_eq!(cache_of("http://uvplugin.localhost/visor.pdf/../secret.txt?v=1"), (StatusCode::FORBIDDEN, CACHE_NO_CACHE.into()));
    }

    #[test]
    fn tipos_mime() {
        assert_eq!(content_type_for(Path::new("a.mjs")), "application/javascript; charset=utf-8");
        assert_eq!(content_type_for(Path::new("a.CSS")), "text/css; charset=utf-8");
        assert_eq!(content_type_for(Path::new("a.wasm")), "application/wasm");
        assert_eq!(content_type_for(Path::new("a.bcmap")), "application/octet-stream");
        assert_eq!(content_type_for(Path::new("a.woff2")), "font/woff2");
    }
}
