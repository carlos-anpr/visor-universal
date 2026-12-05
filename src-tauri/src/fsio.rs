//! Escritura atómica fiable en Windows: `<path>.uvtmp` + reemplazo.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;

pub fn temp_path_for(path: &Path) -> PathBuf {
    let mut s = path.as_os_str().to_owned();
    s.push(".uvtmp");
    PathBuf::from(s)
}

/// Escribe `data` en `path` sin dejar nunca el destino a medias:
/// 1. escribe y sincroniza `<path>.uvtmp`;
/// 2. lo renombra sobre `path` (`MoveFileExW(MOVEFILE_REPLACE_EXISTING)` en Windows),
///    con reintentos si otro proceso (antivirus, indexador, visor) bloquea momentáneamente;
/// 3. si el renombrado sigue fallando, copia el contenido sobre el destino
///    (el temporal sigue intacto hasta que la copia termina).
pub fn write_atomic(path: &Path, data: &[u8]) -> std::io::Result<()> {
    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        if !parent.is_dir() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::NotFound,
                format!("la carpeta «{}» no existe", parent.display()),
            ));
        }
    }
    if path.is_dir() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "la ruta de destino es una carpeta",
        ));
    }
    // Conservar el atributo de solo lectura: si el destino es de solo lectura, fallar.
    if let Ok(meta) = fs::metadata(path) {
        if meta.permissions().readonly() {
            return Err(std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                "el archivo de destino es de solo lectura",
            ));
        }
    }

    let tmp = temp_path_for(path);
    let res = (|| {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(data)?;
        f.sync_all()?;
        drop(f);

        let mut last_err = None;
        for attempt in 0..8u64 {
            match fs::rename(&tmp, path) {
                Ok(()) => return Ok(()),
                Err(e) => {
                    last_err = Some(e);
                    std::thread::sleep(Duration::from_millis(25 * (attempt + 1)));
                }
            }
        }
        // Último recurso: sobrescribir copiando (p. ej. destino abierto sin FILE_SHARE_DELETE).
        match fs::copy(&tmp, path) {
            Ok(_) => {
                if let Ok(f) = fs::OpenOptions::new().write(true).open(path) {
                    let _ = f.sync_all();
                }
                let _ = fs::remove_file(&tmp);
                Ok(())
            }
            Err(copy_err) => Err(last_err.map_or(copy_err, |e| {
                std::io::Error::new(e.kind(), format!("{e} (y la copia también falló)"))
            })),
        }
    })();
    if res.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sobrescribe_archivo_existente() {
        let t = tempfile::tempdir().unwrap();
        let p = t.path().join("doc.pdf");
        write_atomic(&p, b"uno").unwrap();
        write_atomic(&p, b"dos-mas-largo").unwrap();
        write_atomic(&p, b"3").unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"3");
        assert!(!temp_path_for(&p).exists());
    }

    #[test]
    fn sobrescribe_archivo_abierto_para_lectura() {
        let t = tempfile::tempdir().unwrap();
        let p = t.path().join("abierto.pdf");
        fs::write(&p, b"original").unwrap();
        let _reader = fs::File::open(&p).unwrap(); // abierto por "otro visor"
        write_atomic(&p, b"nuevo").unwrap();
        drop(_reader);
        assert_eq!(fs::read(&p).unwrap(), b"nuevo");
    }

    #[test]
    fn carpeta_inexistente_falla() {
        let t = tempfile::tempdir().unwrap();
        assert!(write_atomic(&t.path().join("no/existe.pdf"), b"x").is_err());
    }
}
