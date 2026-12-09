//! uv-pack: valida y empaqueta un plugin de Visor Universal en un `.uvplugin`.
//!
//! Uso: `uv-pack <dir_origen> [archivo_salida.uvplugin]`

use plugin_core::{PluginManifest, MANIFEST_FILE};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use zip::write::SimpleFileOptions;

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.is_empty() || args.len() > 2 || args.iter().any(|a| a == "-h" || a == "--help") {
        eprintln!("Uso: uv-pack <dir_origen> [archivo_salida.uvplugin]");
        return ExitCode::from(2);
    }
    match run(Path::new(&args[0]), args.get(1).map(PathBuf::from)) {
        Ok((out, n, m)) => {
            println!(
                "Paquete creado: {} ({} archivos) — {} {} [{}]",
                out.display(),
                n,
                m.name,
                m.version,
                m.id
            );
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("Error: {e}");
            ExitCode::FAILURE
        }
    }
}

fn run(src: &Path, out: Option<PathBuf>) -> Result<(PathBuf, usize, PluginManifest), String> {
    if !src.is_dir() {
        return Err(format!("«{}» no es una carpeta", src.display()));
    }
    let manifest = PluginManifest::from_dir(src).map_err(|e| e.to_string())?;
    let mut required = vec![manifest.entry.clone()];
    required.extend(manifest.styles.iter().cloned());
    let linux_backends: Vec<_> = manifest.backend.iter().flat_map(|backend| backend.linux_executables()).collect();
    if let Some(exe) = manifest.backend.as_ref().and_then(|b| b.windows_x64.clone()) {
        required.push(exe);
    }
    required.extend(linux_backends.iter().map(|path| (*path).to_owned()));
    for r in &required {
        if !src.join(r).is_file() {
            return Err(format!("falta «{r}» (declarado en {MANIFEST_FILE})"));
        }
    }

    let out = out.unwrap_or_else(|| PathBuf::from(format!("{}-{}.uvplugin", manifest.id, manifest.version)));
    let out_abs = std::path::absolute(&out).unwrap_or_else(|_| out.clone());

    let mut files = Vec::new();
    collect(src, src, &mut files, &out_abs)?;
    files.sort();
    for executable in &linux_backends {
        if files.binary_search_by(|path| path.as_str().cmp(executable)).is_err() {
            return Err(format!("el backend Linux «{executable}» no es un archivo empaquetable"));
        }
    }

    if let Some(parent) = out.parent().filter(|p| !p.as_os_str().is_empty()) {
        fs::create_dir_all(parent).map_err(|e| format!("no se pudo crear «{}»: {e}", parent.display()))?;
    }
    let tmp = out.with_extension("uvplugin.tmp");
    let write = || -> Result<(), String> {
        let f = fs::File::create(&tmp).map_err(|e| format!("no se pudo crear «{}»: {e}", tmp.display()))?;
        let mut z = zip::ZipWriter::new(f);
        let opts = SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated)
            .unix_permissions(0o644);
        for rel in &files {
            let data = fs::read(src.join(rel)).map_err(|e| format!("leyendo «{rel}»: {e}"))?;
            let mode = if linux_backends.contains(&rel.as_str()) { 0o755 } else { 0o644 };
            z.start_file(rel.as_str(), opts.unix_permissions(mode)).map_err(|e| e.to_string())?;
            z.write_all(&data).map_err(|e| e.to_string())?;
        }
        z.finish().map_err(|e| e.to_string())?;
        Ok(())
    };
    if let Err(e) = write() {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    if out.exists() {
        let _ = fs::remove_file(&out);
    }
    fs::rename(&tmp, &out).map_err(|e| format!("no se pudo escribir «{}»: {e}", out.display()))?;
    Ok((out, files.len(), manifest))
}

/// Recoge archivos con rutas POSIX relativas; omite enlaces simbólicos, ocultos
/// tipo `.git`/`.DS_Store`, y el propio archivo de salida.
fn collect(root: &Path, dir: &Path, out: &mut Vec<String>, skip: &Path) -> Result<(), String> {
    let rd = fs::read_dir(dir).map_err(|e| format!("leyendo «{}»: {e}", dir.display()))?;
    for ent in rd.flatten() {
        let name = ent.file_name().to_string_lossy().into_owned();
        if name == ".git" || name == ".DS_Store" || name == "Thumbs.db" || name.ends_with(".uvplugin.tmp") {
            continue;
        }
        let Ok(ft) = ent.file_type() else { continue };
        if ft.is_symlink() {
            continue;
        }
        let p = ent.path();
        if std::path::absolute(&p).ok().as_deref() == Some(skip) {
            continue;
        }
        if ft.is_dir() {
            collect(root, &p, out, skip)?;
        } else if ft.is_file() {
            let rel = p.strip_prefix(root).map_err(|e| e.to_string())?;
            let parts: Vec<String> = rel.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
            let rel = parts.join("/");
            plugin_core::normalize_relative_path(&rel).map_err(|e| e.to_string())?;
            out.push(rel);
        }
    }
    Ok(())
}
