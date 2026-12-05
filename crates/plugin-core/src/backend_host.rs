//! Ejecución del backend nativo opcional de un plugin (`jsonrpc-stdio`):
//! se lanza el ejecutable, se escribe una petición JSON-RPC 2.0 por stdin
//! y se lee la respuesta (primera línea JSON con el mismo `id`) por stdout.

use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

use crate::error::{PluginError, Result};
use crate::manifest::{normalize_relative_path, PluginManifest};

pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(120);

/// Resuelve el ejecutable del backend y verifica que está DENTRO del directorio del plugin.
pub fn resolve_backend_executable(install_dir: &Path, manifest: &PluginManifest) -> Result<PathBuf> {
    let spec = manifest
        .backend
        .as_ref()
        .ok_or_else(|| PluginError::Backend(format!("el plugin «{}» no declara backend", manifest.id)))?;
    let rel = spec
        .windows_x64
        .as_deref()
        .ok_or_else(|| PluginError::Backend("no hay ejecutable para esta plataforma".into()))?;
    let rel = normalize_relative_path(rel)?;
    let base = install_dir
        .canonicalize()
        .map_err(|e| PluginError::Backend(format!("directorio del plugin inaccesible: {e}")))?;
    let exe = base
        .join(&rel)
        .canonicalize()
        .map_err(|_| PluginError::Backend(format!("no existe el ejecutable «{rel}»")))?;
    if !exe.starts_with(&base) || !exe.is_file() {
        return Err(PluginError::Backend("el ejecutable está fuera del directorio del plugin".into()));
    }
    Ok(exe)
}

/// Invoca `method(params)` en el backend del plugin y devuelve `result`.
pub fn invoke_backend(
    install_dir: &Path,
    manifest: &PluginManifest,
    method: &str,
    params: Value,
    timeout: Duration,
) -> Result<Value> {
    if method.is_empty() || method.len() > 256 {
        return Err(PluginError::Backend("nombre de método inválido".into()));
    }
    let exe = resolve_backend_executable(install_dir, manifest)?;
    let mut cmd = Command::new(&exe);
    cmd.current_dir(exe.parent().unwrap_or(install_dir))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| PluginError::Backend(format!("no se pudo iniciar el backend: {e}")))?;

    let req = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
    {
        let mut stdin = child.stdin.take().expect("stdin piped");
        let mut line = serde_json::to_vec(&req)?;
        line.push(b'\n');
        // Si el proceso cierra stdin pronto, igualmente intentamos leer su respuesta.
        let _ = stdin.write_all(&line);
        let _ = stdin.flush();
    } // se cierra stdin → EOF para backends que leen hasta el final

    let stdout = child.stdout.take().expect("stdout piped");
    let stderr = child.stderr.take().expect("stderr piped");
    let (tx, rx) = mpsc::channel::<std::result::Result<Value, String>>();
    std::thread::spawn(move || {
        let reader = BufReader::new(stdout);
        for line in reader.lines() {
            let Ok(line) = line else { break };
            let t = line.trim();
            if t.is_empty() {
                continue;
            }
            if let Ok(v) = serde_json::from_str::<Value>(t) {
                if v.get("id") == Some(&json!(1)) && (v.get("result").is_some() || v.get("error").is_some()) {
                    let _ = tx.send(Ok(v));
                    return;
                }
            }
        }
        let _ = tx.send(Err("el backend terminó sin responder".into()));
    });
    let err_handle = std::thread::spawn(move || {
        // Se lee todo (para no bloquear al hijo) pero solo se conserva el principio.
        let mut buf = Vec::new();
        let _ = std::io::Read::read_to_end(&mut BufReader::new(stderr), &mut buf);
        buf.truncate(8 * 1024);
        String::from_utf8_lossy(&buf).into_owned()
    });

    let outcome = rx.recv_timeout(timeout);
    let _ = child.kill();
    let _ = child.wait();
    let stderr_text = err_handle.join().unwrap_or_default();

    let resp = match outcome {
        Ok(Ok(v)) => v,
        Ok(Err(msg)) => {
            let extra = stderr_text.trim();
            return Err(PluginError::Backend(if extra.is_empty() { msg } else { format!("{msg}: {extra}") }));
        }
        Err(_) => return Err(PluginError::Backend("tiempo de espera agotado".into())),
    };
    if let Some(err) = resp.get("error") {
        let msg = err
            .get("message")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(|| err.to_string());
        return Err(PluginError::Backend(msg));
    }
    Ok(resp.get("result").cloned().unwrap_or(Value::Null))
}
