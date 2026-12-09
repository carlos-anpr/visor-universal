//! Guardado de archivos y estado mediante un temporal junto al destino.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
#[cfg(not(unix))]
use std::time::Duration;

#[cfg(unix)]
pub fn write_atomic(path: &Path, data: &[u8]) -> std::io::Result<()> {
    write_atomic_unix(path, data, None)
}

pub fn write_private_atomic(path: &Path, data: &[u8]) -> std::io::Result<()> {
    #[cfg(unix)]
    return write_atomic_unix(path, data, Some(0o600));
    #[cfg(not(unix))]
    return write_atomic(path, data);
}

#[cfg(unix)]
fn write_atomic_unix(path: &Path, data: &[u8], mode: Option<u32>) -> std::io::Result<()> {
    use std::io::{Error, ErrorKind};
    use std::os::unix::fs::PermissionsExt;

    let (destination, metadata) = resolve_destination(path)?;
    if let Some(metadata) = &metadata {
        if !metadata.is_file() {
            return Err(Error::new(ErrorKind::InvalidInput, "el destino no es un archivo regular"));
        }
        if metadata.permissions().readonly() {
            return Err(Error::new(ErrorKind::PermissionDenied, "el archivo de destino es de solo lectura"));
        }
    }

    let parent = destination.parent().expect("destino absoluto con nombre");
    let mut temporary = tempfile::Builder::new()
        .prefix(".uvtmp-")
        .permissions(fs::Permissions::from_mode(if mode.is_some() || metadata.is_some() {
            0o600
        } else {
            0o666
        }))
        .tempfile_in(parent)?;
    temporary.write_all(data)?;
    let permissions = mode.map(fs::Permissions::from_mode).or_else(|| metadata.map(|m| m.permissions()));
    if let Some(permissions) = permissions {
        temporary.as_file().set_permissions(permissions)?;
    }
    temporary.as_file().sync_all()?;
    temporary.persist(destination).map_err(|error| error.error)?;
    Ok(())
}

#[cfg(unix)]
fn resolve_destination(path: &Path) -> std::io::Result<(PathBuf, Option<fs::Metadata>)> {
    use std::io::{Error, ErrorKind};

    let mut destination = std::path::absolute(path)?;
    for _ in 0..40 {
        match fs::symlink_metadata(&destination) {
            Ok(metadata) if metadata.is_symlink() => {
                let target = fs::read_link(&destination)?;
                destination = destination.parent().expect("enlace con directorio padre").join(target);
            }
            result => {
                let metadata = match result {
                    Ok(metadata) => Some(metadata),
                    Err(error) if error.kind() == ErrorKind::NotFound => None,
                    Err(error) => return Err(error),
                };
                let name = destination.file_name().ok_or_else(|| {
                    Error::new(ErrorKind::InvalidInput, "el destino no tiene nombre de archivo")
                })?;
                let parent = destination.parent().expect("destino absoluto con nombre").canonicalize()?;
                return Ok((parent.join(name), metadata));
            }
        }
    }
    Err(Error::new(ErrorKind::InvalidInput, "demasiados enlaces simbólicos en el destino"))
}

#[cfg(any(not(unix), test))]
fn temp_path_for(path: &Path) -> PathBuf {
    let mut s = path.as_os_str().to_owned();
    s.push(".uvtmp");
    PathBuf::from(s)
}

/// Conserva la estrategia de escritura de Windows para archivos abiertos:
/// 1. escribe y sincroniza `<path>.uvtmp`;
/// 2. lo renombra sobre `path` (`MoveFileExW(MOVEFILE_REPLACE_EXISTING)` en Windows),
///    con reintentos si otro proceso (antivirus, indexador, visor) bloquea momentáneamente;
/// 3. si el renombrado sigue fallando, copia el contenido sobre el destino
///    (el temporal sigue intacto hasta que la copia termina).
#[cfg(not(unix))]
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

    #[cfg(unix)]
    #[test]
    fn sigue_el_enlace_preserva_el_modo_y_no_usa_el_temporal_predecible() {
        use std::os::unix::fs::{symlink, PermissionsExt};

        let directory = tempfile::tempdir().unwrap();
        let data_dir = directory.path().join("datos");
        fs::create_dir(&data_dir).unwrap();
        let destination = data_dir.join("documento");
        let alias = directory.path().join("enlace");
        let other = directory.path().join("otro");
        fs::write(&destination, b"anterior").unwrap();
        fs::set_permissions(&destination, fs::Permissions::from_mode(0o640)).unwrap();
        fs::write(&other, b"intacto").unwrap();
        symlink("datos/documento", &alias).unwrap();
        symlink(&other, temp_path_for(&destination)).unwrap();

        write_atomic(&alias, b"nuevo").unwrap();

        assert_eq!(fs::read_link(&alias).unwrap(), Path::new("datos/documento"));
        assert_eq!(fs::read(&destination).unwrap(), b"nuevo");
        assert_eq!(fs::metadata(&destination).unwrap().permissions().mode() & 0o777, 0o640);
        assert_eq!(fs::read(&other).unwrap(), b"intacto");
        assert_eq!(fs::read_dir(data_dir).unwrap().count(), 2);
    }

    #[cfg(unix)]
    #[test]
    fn respeta_el_destino_de_solo_lectura() {
        use std::os::unix::fs::PermissionsExt;

        let directory = tempfile::tempdir().unwrap();
        let destination = directory.path().join("documento");
        fs::write(&destination, b"anterior").unwrap();
        fs::set_permissions(&destination, fs::Permissions::from_mode(0o444)).unwrap();

        assert_eq!(write_atomic(&destination, b"nuevo").unwrap_err().kind(), std::io::ErrorKind::PermissionDenied);
        assert_eq!(fs::read(destination).unwrap(), b"anterior");
        assert_eq!(fs::read_dir(directory.path()).unwrap().count(), 1);
    }

    #[test]
    fn carpeta_inexistente_falla() {
        let t = tempfile::tempdir().unwrap();
        assert!(write_atomic(&t.path().join("no/existe.pdf"), b"x").is_err());
    }
}
