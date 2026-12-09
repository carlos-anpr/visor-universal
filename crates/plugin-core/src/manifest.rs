use serde::{Deserialize, Serialize};
use std::path::Path;

use crate::error::{IoContext, PluginError, Result};

pub const API_VERSION: &str = "1.0";
pub const MANIFEST_FILE: &str = "manifest.json";
pub const KNOWN_CAPABILITIES: &[&str] = &["read", "write", "search", "print", "export", "backend", "share"];
pub const KNOWN_KINDS: &[&str] = &["viewer", "extension"];

fn default_kind() -> String {
    "viewer".to_string()
}

/// Backend nativo opcional (`jsonrpc-stdio`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackendSpec {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub windows_x64: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub linux_x64: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub linux_arm64: Option<String>,
    #[serde(default = "default_protocol")]
    pub protocol: String,
}

impl BackendSpec {
    pub fn linux_executables(&self) -> impl Iterator<Item = &str> {
        [self.linux_x64.as_deref(), self.linux_arm64.as_deref()].into_iter().flatten()
    }

    pub(crate) fn executable_for_platform(&self) -> Option<&str> {
        #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
        { self.windows_x64.as_deref() }
        #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
        { self.linux_x64.as_deref() }
        #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
        { self.linux_arm64.as_deref() }
        #[cfg(not(any(
            all(target_os = "windows", target_arch = "x86_64"),
            all(target_os = "linux", target_arch = "x86_64"),
            all(target_os = "linux", target_arch = "aarch64")
        )))]
        { None }
    }
}

fn default_protocol() -> String {
    "jsonrpc-stdio".to_string()
}

/// `manifest.json` de un plugin (API 1.0). Ver ARCHITECTURE.md §2.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginManifest {
    pub api_version: String,
    pub id: String,
    #[serde(default = "default_kind")]
    pub kind: String,
    pub name: String,
    pub version: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub extensions: Vec<String>,
    #[serde(default)]
    pub mime_types: Vec<String>,
    pub entry: String,
    #[serde(default)]
    pub styles: Vec<String>,
    #[serde(default)]
    pub capabilities: Vec<String>,
    #[serde(default)]
    pub backend: Option<BackendSpec>,
}

impl PluginManifest {
    /// Parsea, valida y normaliza un manifiesto desde JSON.
    pub fn from_json_str(s: &str) -> Result<Self> {
        let s = s.trim_start_matches('\u{feff}');
        let mut m: PluginManifest = serde_json::from_str(s)
            .map_err(|e| PluginError::InvalidManifest(format!("JSON no válido: {e}")))?;
        m.validate_and_normalize()?;
        Ok(m)
    }

    pub fn from_json_bytes(b: &[u8]) -> Result<Self> {
        let s = std::str::from_utf8(b)
            .map_err(|_| PluginError::InvalidManifest("no es UTF-8".into()))?;
        Self::from_json_str(s)
    }

    /// Lee `<dir>/manifest.json`.
    pub fn from_dir(dir: &Path) -> Result<Self> {
        let p = dir.join(MANIFEST_FILE);
        let bytes = std::fs::read(&p).ctx(&p)?;
        Self::from_json_bytes(&bytes)
    }

    /// Validación estricta + normalización (extensiones en minúsculas sin punto).
    pub fn validate_and_normalize(&mut self) -> Result<()> {
        if self.api_version != API_VERSION {
            return Err(PluginError::InvalidManifest(format!(
                "apiVersion «{}» no soportada (se requiere «{API_VERSION}»)",
                self.api_version
            )));
        }
        validate_plugin_id(&self.id)?;
        let kind = self.kind.trim().to_ascii_lowercase();
        if kind.is_empty() {
            self.kind = default_kind();
        } else if !KNOWN_KINDS.contains(&kind.as_str()) {
            return Err(PluginError::InvalidManifest(format!(
                "«kind» no soportado «{}» (usa viewer o extension)",
                self.kind
            )));
        } else {
            self.kind = kind;
        }
        if self.name.trim().is_empty() {
            return Err(PluginError::InvalidManifest("«name» está vacío".into()));
        }
        if self.version.trim().is_empty() {
            return Err(PluginError::InvalidManifest("«version» está vacía".into()));
        }

        let mut exts = Vec::new();
        for e in &self.extensions {
            let n = normalize_extension(e);
            if n.is_empty()
                || !n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.')
            {
                return Err(PluginError::InvalidManifest(format!("extensión inválida «{e}»")));
            }
            if !exts.contains(&n) {
                exts.push(n);
            }
        }
        if exts.is_empty() && self.kind != "extension" {
            return Err(PluginError::InvalidManifest(
                "«extensions» debe contener al menos una extensión".into(),
            ));
        }
        self.extensions = exts;

        self.entry = normalize_relative_path(&self.entry)
            .map_err(|_| PluginError::InvalidManifest(format!("«entry» inseguro: «{}»", self.entry)))?;
        let mut styles = Vec::new();
        for s in &self.styles {
            styles.push(
                normalize_relative_path(s)
                    .map_err(|_| PluginError::InvalidManifest(format!("estilo inseguro: «{s}»")))?,
            );
        }
        self.styles = styles;

        for c in &self.capabilities {
            if !KNOWN_CAPABILITIES.contains(&c.as_str()) {
                return Err(PluginError::InvalidManifest(format!("capacidad desconocida «{c}»")));
            }
        }

        if let Some(b) = &mut self.backend {
            if b.protocol != "jsonrpc-stdio" {
                return Err(PluginError::InvalidManifest(format!(
                    "protocolo de backend no soportado «{}»",
                    b.protocol
                )));
            }
            for exe in [&mut b.windows_x64, &mut b.linux_x64, &mut b.linux_arm64].into_iter().flatten() {
                *exe = normalize_relative_path(exe).map_err(|_| {
                    PluginError::InvalidManifest(format!("ruta de backend insegura «{exe}»"))
                })?;
            }
        }
        Ok(())
    }

    /// ¿Declara el plugin esta extensión? (acepta «.PDF», «pdf», ...)
    pub fn handles_extension(&self, ext: &str) -> bool {
        let n = normalize_extension(ext);
        !n.is_empty() && self.extensions.iter().any(|e| *e == n)
    }
}

/// `pdf`, `.PDF`, ` Pdf ` → `pdf`.
pub fn normalize_extension(ext: &str) -> String {
    ext.trim().trim_start_matches('.').to_ascii_lowercase()
}

/// `[a-z0-9._-]`, 3..=64, sin `..`, sin empezar/terminar en `.`.
pub fn validate_plugin_id(id: &str) -> Result<()> {
    let ok = (3..=64).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'_' | b'-'))
        && !id.contains("..")
        && !id.starts_with('.')
        && !id.ends_with('.');
    if ok {
        Ok(())
    } else {
        Err(PluginError::InvalidId(id.to_string()))
    }
}

/// Normaliza una ruta relativa segura a formato POSIX (`a/b.js`).
/// Rechaza rutas absolutas, unidades (`C:`), `..`, `\`, componentes vacíos y caracteres de control.
pub fn normalize_relative_path(p: &str) -> Result<String> {
    let err = || PluginError::UnsafePath(p.to_string());
    if p.is_empty() || p.contains('\\') || p.contains(':') || p.starts_with('/') {
        return Err(err());
    }
    if p.chars().any(|c| c.is_control()) {
        return Err(err());
    }
    let mut parts = Vec::new();
    for comp in p.split('/') {
        match comp {
            "." => continue,
            "" | ".." => return Err(err()),
            c => parts.push(c),
        }
    }
    if parts.is_empty() {
        return Err(err());
    }
    Ok(parts.join("/"))
}
