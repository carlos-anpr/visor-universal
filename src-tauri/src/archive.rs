//! Inspección y extracción segura de archivos comprimidos (.zip, .tar,
//! .tar.gz/.tgz y .gz suelto).
//!
//! Todas las funciones son síncronas: los comandos IPC las ejecutan en
//! `spawn_blocking`. Las rutas de las entradas se normalizan y se rechazan las
//! que podrían escapar del destino (Zip Slip), y la extracción se corta en
//! streaming al superar los límites anti-bomba de descompresión.

use serde::Serialize;
use std::fs::{self, File};
use std::io::{self, BufReader, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const MIB: u64 = 1024 * 1024;

#[derive(Debug, Clone, Copy)]
struct Limits {
    /// Máximo de entradas (archivos + carpetas) en un listado.
    max_entries: usize,
    /// Máximo de bytes descomprimidos por archivo extraído.
    max_file: u64,
    /// Máximo de bytes descomprimidos en `extract_all`.
    max_total: u64,
}

const DEFAULT_LIMITS: Limits = Limits { max_entries: 50_000, max_file: 256 * MIB, max_total: 512 * MIB };

/// Tamaño máximo de los metadatos TAR (GNU LongName, PAX) que se cargan en memoria.
const MAX_TAR_META: u64 = MIB;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveEntry {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    pub compressed_size: u64,
    pub modified_ms: u64,
    pub encrypted: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveListing {
    pub format: String,
    pub total_entries: usize,
    pub total_files: usize,
    pub total_dirs: usize,
    pub total_size: u64,
    pub total_compressed_size: u64,
    pub entries: Vec<ArchiveEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveExtractResult {
    pub extracted_files: usize,
    pub total_bytes: u64,
    pub dest_dir: String,
}

// ---------------- API pública ----------------

pub fn list_archive(path: &Path) -> Result<ArchiveListing, String> {
    list_archive_with(path, &DEFAULT_LIMITS)
}

pub fn extract_entry_temp(archive_path: &Path, entry_path: &str) -> Result<String, String> {
    let base = std::env::temp_dir().join("VisorUniversal").join("archive-preview");
    extract_entry_temp_in(&base, archive_path, entry_path, &DEFAULT_LIMITS)
}

pub fn extract_entry_to(archive_path: &Path, entry_path: &str, dest_path: &Path) -> Result<String, String> {
    extract_entry_to_with(archive_path, entry_path, dest_path, &DEFAULT_LIMITS)
}

pub fn extract_all(archive_path: &Path, dest_dir: &Path) -> Result<ArchiveExtractResult, String> {
    extract_all_with(archive_path, dest_dir, &DEFAULT_LIMITS)
}

// ---------------- Implementación ----------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Format {
    Zip,
    Tar,
    TarGz,
    Gz,
}

impl Format {
    fn as_str(self) -> &'static str {
        match self {
            Format::Zip => "zip",
            Format::Tar => "tar",
            Format::TarGz => "tar.gz",
            Format::Gz => "gz",
        }
    }
}

fn open_archive(path: &Path) -> Result<File, String> {
    File::open(path).map_err(|e| format!("No se pudo abrir «{}»: {e}", path.display()))
}

fn detect_format(path: &Path) -> Result<Format, String> {
    let name = path.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    if name.ends_with(".tar.gz") || name.ends_with(".tgz") {
        return Ok(Format::TarGz);
    }
    if name.ends_with(".tar") {
        return Ok(Format::Tar);
    }
    if name.ends_with(".zip") {
        return Ok(Format::Zip);
    }
    if name.ends_with(".gz") {
        return Ok(Format::Gz);
    }
    // Extensión desconocida: se mira la firma del contenido.
    let mut head = Vec::with_capacity(512);
    open_archive(path)?
        .take(512)
        .read_to_end(&mut head)
        .map_err(|e| format!("No se pudo leer «{}»: {e}", path.display()))?;
    if head.starts_with(b"PK\x03\x04") || head.starts_with(b"PK\x05\x06") {
        Ok(Format::Zip)
    } else if head.starts_with(&[0x1f, 0x8b]) {
        Ok(Format::Gz)
    } else if head.len() == 512 && &head[257..262] == b"ustar" {
        Ok(Format::Tar)
    } else {
        Err("Formato de archivo comprimido no soportado (se admiten .zip, .tar, .tar.gz, .tgz y .gz)".into())
    }
}

/// Normaliza la ruta de una entrada (`\` → `/`, sin `./` ni `/` iniciales) y
/// rechaza las que podrían escapar del destino. Devuelve cadena vacía para la
/// propia raíz (`./`, `/`).
fn sanitize_entry_path(raw: &str) -> Result<String, String> {
    let unsafe_path = || format!("Ruta insegura en el archivo comprimido: «{raw}»");
    let s = raw.replace('\\', "/");
    let bytes = s.as_bytes();
    if s.contains('\0') || s.starts_with("//") || (bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':') {
        return Err(unsafe_path());
    }
    let mut parts = Vec::new();
    for part in s.split('/') {
        match part {
            "" | "." => {}
            ".." => return Err(unsafe_path()),
            p if p.contains(':') => return Err(unsafe_path()),
            p => parts.push(p),
        }
    }
    Ok(parts.join("/"))
}

fn entry_name(path: &str) -> String {
    path.rsplit('/').next().unwrap_or(path).to_string()
}

/// Nombre de archivo válido en cualquier sistema, conservando la extensión.
fn sanitize_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') { '_' } else { c })
        .collect();
    let cleaned = cleaned.trim_end_matches(['.', ' ']).trim();
    if cleaned.is_empty() {
        "archivo".into()
    } else {
        cleaned.to_string()
    }
}

fn mtime_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Días desde 1970-01-01 para una fecha civil (algoritmo de H. Hinnant).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = (if y >= 0 { y } else { y - 399 }) / 400;
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn zip_datetime_ms(dt: Option<zip::DateTime>) -> u64 {
    let Some(dt) = dt else { return 0 };
    let days = days_from_civil(dt.year() as i64, dt.month() as i64, dt.day() as i64);
    let secs = days * 86_400 + dt.hour() as i64 * 3600 + dt.minute() as i64 * 60 + dt.second() as i64;
    u64::try_from(secs).map(|s| s * 1000).unwrap_or(0)
}

fn zip_error(e: zip::result::ZipError) -> String {
    match e {
        zip::result::ZipError::UnsupportedArchive(msg) if msg == zip::result::ZipError::PASSWORD_REQUIRED => {
            "La entrada está cifrada con contraseña; no se puede extraer".into()
        }
        e => format!("El archivo ZIP no es válido o está dañado: {e}"),
    }
}

fn encrypted_error(path: &str) -> String {
    format!("La entrada «{path}» está cifrada con contraseña; no se puede extraer")
}

// ---------- Recorrido común ----------

enum Want {
    Skip,
    Data,
}

trait Visitor {
    /// Se llama con cada entrada válida (archivo o carpeta).
    fn entry(&mut self, entry: &ArchiveEntry) -> Result<Want, String>;
    /// Contenido de una entrada de archivo para la que `entry` devolvió `Want::Data`.
    /// Devuelve `false` para terminar el recorrido.
    fn data(&mut self, entry: &ArchiveEntry, reader: &mut dyn Read) -> Result<bool, String>;
}

fn walk(path: &Path, limits: &Limits, visitor: &mut dyn Visitor) -> Result<Format, String> {
    let format = detect_format(path)?;
    let file = open_archive(path)?;
    match format {
        Format::Zip => walk_zip(file, limits, visitor)?,
        Format::Tar => walk_tar(BufReader::new(file), limits, visitor)?,
        Format::TarGz => {
            walk_tar(BufReader::new(flate2::read::MultiGzDecoder::new(BufReader::new(file))), limits, visitor)?
        }
        Format::Gz => walk_gz(path, file, visitor)?,
    }
    Ok(format)
}

fn walk_zip(file: File, limits: &Limits, visitor: &mut dyn Visitor) -> Result<(), String> {
    let mut archive = zip::ZipArchive::new(BufReader::new(file)).map_err(zip_error)?;
    if archive.len() > limits.max_entries {
        return Err(too_many_entries(limits));
    }
    for i in 0..archive.len() {
        let entry = {
            let f = archive.by_index_raw(i).map_err(zip_error)?;
            if f.is_symlink() {
                continue;
            }
            let raw = f.name().map_err(|_| "El archivo ZIP contiene un nombre de entrada no válido".to_string())?;
            let path = sanitize_entry_path(&raw)?;
            if path.is_empty() {
                continue;
            }
            let is_dir = f.is_dir();
            ArchiveEntry {
                name: entry_name(&path),
                path,
                is_dir,
                size: if is_dir { 0 } else { f.size() },
                compressed_size: if is_dir { 0 } else { f.compressed_size() },
                modified_ms: zip_datetime_ms(f.last_modified()),
                encrypted: f.encrypted(),
            }
        };
        match visitor.entry(&entry)? {
            Want::Skip => {}
            Want::Data => {
                if entry.encrypted {
                    return Err(encrypted_error(&entry.path));
                }
                let mut reader = archive.by_index(i).map_err(|e| match e {
                    zip::result::ZipError::UnsupportedArchive(msg) if msg == zip::result::ZipError::PASSWORD_REQUIRED => {
                        encrypted_error(&entry.path)
                    }
                    e => zip_error(e),
                })?;
                if !visitor.data(&entry, &mut reader)? {
                    break;
                }
            }
        }
    }
    Ok(())
}

fn too_many_entries(limits: &Limits) -> String {
    format!("El archivo comprimido tiene más de {} entradas; no se puede abrir", limits.max_entries)
}

fn gz_entry_name(path: &Path) -> String {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let base = if name.to_lowercase().ends_with(".gz") { &name[..name.len() - 3] } else { name.as_str() };
    sanitize_file_name(base)
}

fn walk_gz(path: &Path, mut file: File, visitor: &mut dyn Visitor) -> Result<(), String> {
    let meta = file.metadata().map_err(|e| format!("No se pudo leer «{}»: {e}", path.display()))?;
    // ISIZE del pie gzip: tamaño descomprimido módulo 2^32 (orientativo).
    let mut size = 0;
    if meta.len() >= 18 {
        let mut trailer = [0u8; 4];
        if file.seek(SeekFrom::End(-4)).and_then(|_| file.read_exact(&mut trailer)).is_ok() {
            size = u32::from_le_bytes(trailer) as u64;
        }
        file.seek(SeekFrom::Start(0)).map_err(|e| format!("No se pudo leer «{}»: {e}", path.display()))?;
    }
    let name = gz_entry_name(path);
    let entry = ArchiveEntry {
        path: name.clone(),
        name,
        is_dir: false,
        size,
        compressed_size: meta.len(),
        modified_ms: mtime_ms(&meta),
        encrypted: false,
    };
    if let Want::Data = visitor.entry(&entry)? {
        let mut reader = flate2::read::GzDecoder::new(BufReader::new(file));
        visitor.data(&entry, &mut reader)?;
    }
    Ok(())
}

// ---------- Lector TAR (USTAR, GNU LongName, PAX) ----------

const BLOCK: usize = 512;

fn tar_err(msg: &str) -> String {
    format!("El archivo TAR no es válido o está dañado: {msg}")
}

fn io_tar_err(e: io::Error) -> String {
    tar_err(&e.to_string())
}

/// Lee un bloque completo. `Ok(false)` si el flujo termina justo antes del bloque.
fn read_block<R: Read>(r: &mut R, block: &mut [u8; BLOCK]) -> Result<bool, String> {
    let mut filled = 0;
    while filled < BLOCK {
        match r.read(&mut block[filled..]) {
            Ok(0) if filled == 0 => return Ok(false),
            Ok(0) => return Err(tar_err("cabecera truncada")),
            Ok(n) => filled += n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
            Err(e) => return Err(io_tar_err(e)),
        }
    }
    Ok(true)
}

fn cstr(field: &[u8]) -> String {
    let end = field.iter().position(|b| *b == 0).unwrap_or(field.len());
    String::from_utf8_lossy(&field[..end]).into_owned()
}

fn parse_numeric(field: &[u8]) -> Result<u64, String> {
    if field.first().is_some_and(|b| b & 0x80 != 0) {
        // Codificación base-256 de GNU para valores grandes.
        let mut value: u64 = (field[0] & 0x7f) as u64;
        for b in &field[1..] {
            value = value.checked_mul(256).and_then(|v| v.checked_add(*b as u64)).ok_or_else(|| tar_err("campo numérico desbordado"))?;
        }
        return Ok(value);
    }
    let text = cstr(field);
    let text = text.trim_matches(|c: char| c == ' ' || c == '\0');
    if text.is_empty() {
        return Ok(0);
    }
    u64::from_str_radix(text, 8).map_err(|_| tar_err("campo numérico no válido"))
}

fn verify_checksum(block: &[u8; BLOCK]) -> Result<(), String> {
    let expected = parse_numeric(&block[148..156])?;
    let mut unsigned: u64 = 0;
    let mut signed: i64 = 0;
    for (i, b) in block.iter().enumerate() {
        let b = if (148..156).contains(&i) { b' ' } else { *b };
        unsigned += b as u64;
        signed += b as i8 as i64;
    }
    if expected == unsigned || expected as i64 == signed {
        Ok(())
    } else {
        Err(tar_err("suma de comprobación de cabecera incorrecta"))
    }
}

fn skip_exact<R: Read>(r: &mut R, n: u64) -> Result<(), String> {
    let copied = io::copy(&mut r.by_ref().take(n), &mut io::sink()).map_err(io_tar_err)?;
    if copied < n {
        return Err(tar_err("contenido truncado"));
    }
    Ok(())
}

fn padding(size: u64) -> u64 {
    (BLOCK as u64 - size % BLOCK as u64) % BLOCK as u64
}

fn read_tar_meta<R: Read>(r: &mut R, size: u64) -> Result<Vec<u8>, String> {
    if size > MAX_TAR_META {
        return Err(tar_err("metadatos de cabecera demasiado grandes"));
    }
    let mut data = Vec::with_capacity(size as usize);
    r.by_ref().take(size).read_to_end(&mut data).map_err(io_tar_err)?;
    if (data.len() as u64) < size {
        return Err(tar_err("metadatos truncados"));
    }
    skip_exact(r, padding(size))?;
    Ok(data)
}

#[derive(Default)]
struct Pax {
    path: Option<String>,
    size: Option<u64>,
}

fn parse_pax(data: &[u8], pax: &mut Pax) -> Result<(), String> {
    let mut rest = data;
    while !rest.is_empty() {
        let space = rest.iter().position(|b| *b == b' ').ok_or_else(|| tar_err("registro PAX no válido"))?;
        let len: usize = std::str::from_utf8(&rest[..space])
            .ok()
            .and_then(|s| s.parse().ok())
            .ok_or_else(|| tar_err("longitud de registro PAX no válida"))?;
        if len <= space + 1 || len > rest.len() {
            return Err(tar_err("registro PAX no válido"));
        }
        let record = &rest[space + 1..len];
        let record = record.strip_suffix(b"\n").unwrap_or(record);
        if let Some(eq) = record.iter().position(|b| *b == b'=') {
            let (key, value) = (&record[..eq], &record[eq + 1..]);
            match key {
                b"path" => pax.path = Some(String::from_utf8_lossy(value).into_owned()),
                b"size" => {
                    pax.size = Some(
                        std::str::from_utf8(value)
                            .ok()
                            .and_then(|s| s.parse().ok())
                            .ok_or_else(|| tar_err("tamaño PAX no válido"))?,
                    )
                }
                _ => {}
            }
        }
        rest = &rest[len..];
    }
    Ok(())
}

fn walk_tar<R: Read>(mut r: R, limits: &Limits, visitor: &mut dyn Visitor) -> Result<(), String> {
    let mut block = [0u8; BLOCK];
    let mut long_name: Option<String> = None;
    let mut pax = Pax::default();
    let mut count = 0usize;
    loop {
        if !read_block(&mut r, &mut block)? || block.iter().all(|b| *b == 0) {
            break;
        }
        verify_checksum(&block)?;
        let typeflag = block[156];
        let mut size = parse_numeric(&block[124..136])?;
        match typeflag {
            b'L' => {
                let data = read_tar_meta(&mut r, size)?;
                long_name = Some(cstr(&data));
                continue;
            }
            b'x' => {
                let data = read_tar_meta(&mut r, size)?;
                parse_pax(&data, &mut pax)?;
                continue;
            }
            b'g' | b'K' => {
                skip_exact(&mut r, size + padding(size))?;
                continue;
            }
            _ => {}
        }

        let mut raw = cstr(&block[0..100]);
        if &block[257..263] == b"ustar\0" {
            let prefix = cstr(&block[345..500]);
            if !prefix.is_empty() {
                raw = format!("{prefix}/{raw}");
            }
        }
        if let Some(name) = long_name.take() {
            raw = name;
        }
        let pax = std::mem::take(&mut pax);
        if let Some(path) = pax.path {
            raw = path;
        }
        if let Some(s) = pax.size {
            size = s;
        }
        let mtime = parse_numeric(&block[136..148]).unwrap_or(0);

        let is_dir = match typeflag {
            b'5' => Some(true),
            b'0' | 0 | b'7' => Some(raw.ends_with('/')),
            // Enlaces, dispositivos, FIFO…: no se listan ni se extraen.
            _ => None,
        };
        let mut data = (&mut r).take(size);
        let mut keep_going = true;
        if let Some(is_dir) = is_dir {
            let path = sanitize_entry_path(&raw)?;
            if !path.is_empty() {
                count += 1;
                if count > limits.max_entries {
                    return Err(too_many_entries(limits));
                }
                let file_size = if is_dir { 0 } else { size };
                let entry = ArchiveEntry {
                    name: entry_name(&path),
                    path,
                    is_dir,
                    size: file_size,
                    compressed_size: file_size,
                    modified_ms: mtime.saturating_mul(1000),
                    encrypted: false,
                };
                match visitor.entry(&entry)? {
                    Want::Skip => {}
                    Want::Data => keep_going = visitor.data(&entry, &mut data)?,
                }
            }
        }
        if !keep_going {
            break;
        }
        io::copy(&mut data, &mut io::sink()).map_err(io_tar_err)?;
        if data.limit() > 0 {
            return Err(tar_err("contenido truncado"));
        }
        skip_exact(&mut r, padding(size))?;
    }
    Ok(())
}

// ---------- Listado ----------

struct ListVisitor(Vec<ArchiveEntry>);

impl Visitor for ListVisitor {
    fn entry(&mut self, entry: &ArchiveEntry) -> Result<Want, String> {
        self.0.push(entry.clone());
        Ok(Want::Skip)
    }
    fn data(&mut self, _: &ArchiveEntry, _: &mut dyn Read) -> Result<bool, String> {
        Ok(true)
    }
}

fn list_archive_with(path: &Path, limits: &Limits) -> Result<ArchiveListing, String> {
    let mut visitor = ListVisitor(Vec::new());
    let format = walk(path, limits, &mut visitor)?;
    let entries = visitor.0;
    let total_files = entries.iter().filter(|e| !e.is_dir).count();
    let total_size = entries.iter().map(|e| e.size).fold(0u64, u64::saturating_add);
    let total_compressed_size = match format {
        Format::Zip => entries.iter().map(|e| e.compressed_size).fold(0u64, u64::saturating_add),
        _ => fs::metadata(path).map(|m| m.len()).unwrap_or(0),
    };
    Ok(ArchiveListing {
        format: format.as_str().into(),
        total_entries: entries.len(),
        total_files,
        total_dirs: entries.len() - total_files,
        total_size,
        total_compressed_size,
        entries,
    })
}

// ---------- Escritura ----------

enum CopyError {
    TooBig,
    Other(String),
}

/// Copia `reader` a un temporal junto a `dest` y lo renombra sobre `dest`.
/// Corta en cuanto se superan `cap` bytes, sin cargar nada en memoria.
fn write_stream_atomic(dest: &Path, reader: &mut dyn Read, cap: u64, sync: bool) -> Result<u64, CopyError> {
    let io_err = |e: io::Error| CopyError::Other(format!("No se pudo escribir «{}»: {e}", dest.display()));
    let parent = dest.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
    if !parent.is_dir() {
        return Err(CopyError::Other(format!("La carpeta «{}» no existe", parent.display())));
    }
    if dest.is_dir() {
        return Err(CopyError::Other(format!("«{}» es una carpeta", dest.display())));
    }
    let mut temporary = tempfile::Builder::new().prefix(".uvtmp-").tempfile_in(parent).map_err(io_err)?;
    let written = io::copy(&mut reader.take(cap.saturating_add(1)), temporary.as_file_mut()).map_err(|e| {
        CopyError::Other(format!("No se pudo descomprimir la entrada: {e}"))
    })?;
    if written > cap {
        return Err(CopyError::TooBig);
    }
    temporary.as_file_mut().flush().map_err(io_err)?;
    if sync {
        temporary.as_file().sync_all().map_err(io_err)?;
    }
    temporary.persist(dest).map_err(|e| io_err(e.error))?;
    Ok(written)
}

fn file_too_big(path: &str, limits: &Limits) -> String {
    format!(
        "La entrada «{path}» supera el límite de {} MiB por archivo (posible bomba de descompresión)",
        limits.max_file / MIB
    )
}

/// Extrae una entrada de archivo a `dest` de forma atómica.
fn extract_one(archive_path: &Path, entry_path: &str, dest: &Path, limits: &Limits, sync: bool) -> Result<u64, String> {
    struct Find<'a> {
        target: String,
        dest: &'a Path,
        limits: &'a Limits,
        sync: bool,
        result: Option<Result<u64, String>>,
    }
    impl Visitor for Find<'_> {
        fn entry(&mut self, entry: &ArchiveEntry) -> Result<Want, String> {
            if entry.path != self.target {
                return Ok(Want::Skip);
            }
            if entry.is_dir {
                return Err(format!("«{}» es una carpeta, no un archivo", entry.path));
            }
            Ok(Want::Data)
        }
        fn data(&mut self, entry: &ArchiveEntry, reader: &mut dyn Read) -> Result<bool, String> {
            self.result = Some(match write_stream_atomic(self.dest, reader, self.limits.max_file, self.sync) {
                Ok(n) => Ok(n),
                Err(CopyError::TooBig) => Err(file_too_big(&entry.path, self.limits)),
                Err(CopyError::Other(e)) => Err(e),
            });
            Ok(false)
        }
    }

    let target = sanitize_entry_path(entry_path)?;
    if target.is_empty() {
        return Err("Ruta de entrada vacía".into());
    }
    let mut finder = Find { target, dest, limits, sync, result: None };
    walk(archive_path, limits, &mut finder)?;
    finder.result.unwrap_or_else(|| Err(format!("No se encontró la entrada «{entry_path}» en el archivo comprimido")))
}

/// Hash FNV-1a de 64 bits: estable entre ejecuciones y versiones de Rust.
fn fnv1a(parts: &[&[u8]]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for part in parts {
        for b in part.iter().chain(std::iter::once(&0xff)) {
            hash ^= *b as u64;
            hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
        }
    }
    hash
}

fn extract_entry_temp_in(base: &Path, archive_path: &Path, entry_path: &str, limits: &Limits) -> Result<String, String> {
    let meta = fs::metadata(archive_path).map_err(|e| format!("No se pudo abrir «{}»: {e}", archive_path.display()))?;
    let modified_ns = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let canonical = archive_path.canonicalize().unwrap_or_else(|_| archive_path.to_path_buf());
    let target = sanitize_entry_path(entry_path)?;
    let hash = fnv1a(&[
        canonical.to_string_lossy().as_bytes(),
        &modified_ns.to_le_bytes(),
        &meta.len().to_le_bytes(),
        target.as_bytes(),
    ]);
    let dir = base.join(format!("{hash:016x}"));
    let file = dir.join(sanitize_file_name(&entry_name(&target)));
    if file.is_file() {
        return Ok(file.to_string_lossy().into_owned());
    }
    fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear la carpeta temporal «{}»: {e}", dir.display()))?;
    extract_one(archive_path, &target, &file, limits, false)?;
    Ok(file.to_string_lossy().into_owned())
}

fn extract_entry_to_with(archive_path: &Path, entry_path: &str, dest_path: &Path, limits: &Limits) -> Result<String, String> {
    extract_one(archive_path, entry_path, dest_path, limits, true)?;
    Ok(dest_path.to_string_lossy().into_owned())
}

fn extract_all_with(archive_path: &Path, dest_dir: &Path, limits: &Limits) -> Result<ArchiveExtractResult, String> {
    // Primera pasada: valida TODAS las rutas antes de escribir nada.
    let listing = list_archive_with(archive_path, limits)?;
    if let Some(e) = listing.entries.iter().find(|e| e.encrypted) {
        return Err(encrypted_error(&e.path));
    }

    fs::create_dir_all(dest_dir).map_err(|e| format!("No se pudo crear la carpeta «{}»: {e}", dest_dir.display()))?;
    let root = dest_dir.canonicalize().map_err(|e| format!("No se pudo abrir la carpeta «{}»: {e}", dest_dir.display()))?;

    struct All<'a> {
        root: PathBuf,
        limits: &'a Limits,
        files: usize,
        total: u64,
    }
    impl All<'_> {
        /// Crea `dir` dentro de la raíz y comprueba que no escapa por un enlace.
        fn ensure_dir(&self, dir: &Path) -> Result<(), String> {
            fs::create_dir_all(dir).map_err(|e| format!("No se pudo crear la carpeta «{}»: {e}", dir.display()))?;
            let real = dir.canonicalize().map_err(|e| format!("No se pudo abrir la carpeta «{}»: {e}", dir.display()))?;
            if !real.starts_with(&self.root) {
                return Err(format!("La carpeta «{}» sale del destino; extracción cancelada", dir.display()));
            }
            Ok(())
        }
    }
    impl Visitor for All<'_> {
        fn entry(&mut self, entry: &ArchiveEntry) -> Result<Want, String> {
            if entry.is_dir {
                self.ensure_dir(&self.root.join(&entry.path))?;
                return Ok(Want::Skip);
            }
            Ok(Want::Data)
        }
        fn data(&mut self, entry: &ArchiveEntry, reader: &mut dyn Read) -> Result<bool, String> {
            let dest = self.root.join(&entry.path);
            if let Some(parent) = dest.parent() {
                self.ensure_dir(parent)?;
            }
            let remaining = self.limits.max_total - self.total;
            let cap = self.limits.max_file.min(remaining);
            match write_stream_atomic(&dest, reader, cap, false) {
                Ok(n) => {
                    self.files += 1;
                    self.total += n;
                    Ok(true)
                }
                Err(CopyError::TooBig) if cap == self.limits.max_file => Err(file_too_big(&entry.path, self.limits)),
                Err(CopyError::TooBig) => Err(format!(
                    "El contenido descomprimido supera el límite total de {} MiB (posible bomba de descompresión); extracción interrumpida",
                    self.limits.max_total / MIB
                )),
                Err(CopyError::Other(e)) => Err(e),
            }
        }
    }

    let mut all = All { root, limits, files: 0, total: 0 };
    walk(archive_path, limits, &mut all)?;
    Ok(ArchiveExtractResult {
        extracted_files: all.files,
        total_bytes: all.total,
        dest_dir: all.root.to_string_lossy().into_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::GzEncoder;
    use flate2::Compression;
    use zip::write::SimpleFileOptions;

    fn write_zip(path: &Path, entries: &[(&str, &[u8])]) {
        let mut z = zip::ZipWriter::new(File::create(path).unwrap());
        let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for (name, data) in entries {
            if name.ends_with('/') {
                z.add_directory(*name, opts).unwrap();
            } else {
                z.start_file(*name, opts).unwrap();
                z.write_all(data).unwrap();
            }
        }
        z.finish().unwrap();
    }

    // ----- Escritor TAR mínimo para las pruebas -----

    fn tar_header(name: &str, size: u64, typeflag: u8, prefix: &str) -> [u8; BLOCK] {
        let mut h = [0u8; BLOCK];
        h[..name.len()].copy_from_slice(name.as_bytes());
        h[100..108].copy_from_slice(b"0000644\0");
        h[108..116].copy_from_slice(b"0000000\0");
        h[116..124].copy_from_slice(b"0000000\0");
        h[124..136].copy_from_slice(format!("{size:011o}\0").as_bytes());
        h[136..148].copy_from_slice(format!("{:011o}\0", 1_700_000_000u64).as_bytes());
        h[156] = typeflag;
        h[257..263].copy_from_slice(b"ustar\0");
        h[263..265].copy_from_slice(b"00");
        h[345..345 + prefix.len()].copy_from_slice(prefix.as_bytes());
        h[148..156].copy_from_slice(b"        ");
        let sum: u64 = h.iter().map(|b| *b as u64).sum();
        h[148..156].copy_from_slice(format!("{sum:06o}\0 ").as_bytes());
        h
    }

    fn tar_data(out: &mut Vec<u8>, data: &[u8]) {
        out.extend_from_slice(data);
        out.resize(out.len() + padding(data.len() as u64) as usize, 0);
    }

    fn tar_file(out: &mut Vec<u8>, name: &str, data: &[u8]) {
        out.extend_from_slice(&tar_header(name, data.len() as u64, b'0', ""));
        tar_data(out, data);
    }

    fn pax_record(key: &str, value: &str) -> String {
        let body = format!(" {key}={value}\n");
        let mut len = body.len() + 1;
        while format!("{len}{body}").len() != len {
            len += 1;
        }
        format!("{len}{body}")
    }

    /// TAR con carpetas, prefijo USTAR, GNU LongName, PAX y un enlace (ignorado).
    fn sample_tar(long: &str, pax_path: &str) -> Vec<u8> {
        let mut t = Vec::new();
        t.extend_from_slice(&tar_header("docs/", 0, b'5', ""));
        tar_file(&mut t, "docs/a.txt", b"hola");
        t.extend_from_slice(&tar_header("b.txt", 5, b'0', "docs/sub"));
        tar_data(&mut t, b"mundo");
        // GNU LongName
        let mut name = long.as_bytes().to_vec();
        name.push(0);
        t.extend_from_slice(&tar_header("././@LongLink", name.len() as u64, b'L', ""));
        tar_data(&mut t, &name);
        tar_file(&mut t, "truncado", b"largo");
        // PAX
        let pax = pax_record("path", pax_path);
        t.extend_from_slice(&tar_header("PaxHeaders/x", pax.len() as u64, b'x', ""));
        tar_data(&mut t, pax.as_bytes());
        tar_file(&mut t, "corto", b"pax!");
        // Enlace simbólico: no se lista.
        t.extend_from_slice(&tar_header("enlace", 0, b'2', ""));
        t.extend_from_slice(&[0u8; BLOCK * 2]);
        t
    }

    fn gzip(data: &[u8]) -> Vec<u8> {
        let mut e = GzEncoder::new(Vec::new(), Compression::default());
        e.write_all(data).unwrap();
        e.finish().unwrap()
    }

    fn paths(listing: &ArchiveListing) -> Vec<&str> {
        listing.entries.iter().map(|e| e.path.as_str()).collect()
    }

    #[test]
    fn normaliza_y_rechaza_rutas() {
        assert_eq!(sanitize_entry_path("./a\\b/./c.txt").unwrap(), "a/b/c.txt");
        assert_eq!(sanitize_entry_path("/etc/x").unwrap(), "etc/x");
        assert_eq!(sanitize_entry_path("./").unwrap(), "");
        for bad in ["../evil.txt", "a/../../b", "a\\..\\b", "C:/Windows/x", "c:x", "\\\\server\\share\\x", "a/b:c"] {
            assert!(sanitize_entry_path(bad).is_err(), "{bad}");
        }
        assert_eq!(sanitize_file_name("a<b>?.txt"), "a_b__.txt");
        assert_eq!(sanitize_file_name(". "), "archivo");
    }

    #[test]
    fn zip_lista_y_extrae() {
        let t = tempfile::tempdir().unwrap();
        let z = t.path().join("datos.zip");
        write_zip(&z, &[("carpeta/", b""), ("carpeta/uno.txt", b"uno"), ("raiz.pdf", b"%PDF-1.4 dos")]);

        let listing = list_archive(&z).unwrap();
        assert_eq!(listing.format, "zip");
        assert_eq!(paths(&listing), ["carpeta", "carpeta/uno.txt", "raiz.pdf"]);
        assert_eq!((listing.total_entries, listing.total_files, listing.total_dirs), (3, 2, 1));
        assert_eq!(listing.total_size, 15);
        assert!(listing.entries[0].is_dir);
        assert_eq!(listing.entries[1].name, "uno.txt");
        assert!(listing.entries[1].modified_ms > 0);
        let json = serde_json::to_value(&listing).unwrap();
        assert!(json["entries"][0]["isDir"].as_bool().unwrap());
        assert!(json.get("totalCompressedSize").is_some());

        // Una entrada a temporal (y reutilización).
        let base = t.path().join("preview");
        let tmp = extract_entry_temp_in(&base, &z, "raiz.pdf", &DEFAULT_LIMITS).unwrap();
        assert!(tmp.ends_with("raiz.pdf"));
        assert_eq!(fs::read(&tmp).unwrap(), b"%PDF-1.4 dos");
        fs::write(&tmp, b"cache").unwrap();
        assert_eq!(extract_entry_temp_in(&base, &z, "raiz.pdf", &DEFAULT_LIMITS).unwrap(), tmp);
        assert_eq!(fs::read(&tmp).unwrap(), b"cache");

        // A destino.
        let dest = t.path().join("salida.txt");
        fs::write(&dest, b"anterior").unwrap();
        extract_entry_to(&z, "carpeta/uno.txt", &dest).unwrap();
        assert_eq!(fs::read(&dest).unwrap(), b"uno");
        assert!(extract_entry_to(&z, "no-existe", &dest).unwrap_err().contains("No se encontró"));
        assert!(extract_entry_to(&z, "carpeta", &dest).unwrap_err().contains("carpeta"));
        assert!(extract_entry_to(&z, "raiz.pdf", &t.path().join("no/existe.pdf")).is_err());

        // Todo.
        let out = t.path().join("todo");
        let r = extract_all(&z, &out).unwrap();
        assert_eq!((r.extracted_files, r.total_bytes), (2, 15));
        assert_eq!(fs::read(out.join("carpeta/uno.txt")).unwrap(), b"uno");
        assert_eq!(fs::read(out.join("raiz.pdf")).unwrap(), b"%PDF-1.4 dos");
    }

    #[test]
    fn extract_entry_temp_usa_la_carpeta_de_preview() {
        let t = tempfile::tempdir().unwrap();
        let z = t.path().join("p.zip");
        write_zip(&z, &[("x/hoja.csv", b"a;b")]);
        let p = extract_entry_temp(&z, "x/hoja.csv").unwrap();
        assert!(Path::new(&p).starts_with(std::env::temp_dir().join("VisorUniversal").join("archive-preview")));
        assert_eq!(fs::read(&p).unwrap(), b"a;b");
        let _ = fs::remove_dir_all(Path::new(&p).parent().unwrap());
    }

    #[test]
    fn zip_slip_rechazado() {
        let t = tempfile::tempdir().unwrap();
        let z = t.path().join("malo.zip");
        write_zip(&z, &[("bien.txt", b"ok"), ("../evil.txt", b"mal")]);
        let err = list_archive(&z).unwrap_err();
        assert!(err.contains("Ruta insegura"), "{err}");
        let out = t.path().join("dest");
        assert!(extract_all(&z, &out).is_err());
        assert!(!t.path().join("evil.txt").exists());
        assert!(!out.join("bien.txt").exists(), "no debe extraer nada si alguna ruta es insegura");
        assert!(extract_entry_to(&z, "../evil.txt", &t.path().join("x")).is_err());
    }

    #[test]
    fn tar_y_tar_gz_con_subcarpetas_y_nombres_largos() {
        let t = tempfile::tempdir().unwrap();
        let long = format!("{}/{}.txt", "carpeta-larga".repeat(6), "n".repeat(120));
        let pax_path = format!("pax/{}.md", "p".repeat(150));
        let tar = sample_tar(&long, &pax_path);
        let expected = vec!["docs", "docs/a.txt", "docs/sub/b.txt", long.as_str(), pax_path.as_str()];

        for (file, data, format) in [("a.tar", tar.clone(), "tar"), ("a.tar.gz", gzip(&tar), "tar.gz"), ("a.tgz", gzip(&tar), "tar.gz")] {
            let p = t.path().join(file);
            fs::write(&p, &data).unwrap();
            let listing = list_archive(&p).unwrap();
            assert_eq!(listing.format, format);
            assert_eq!(paths(&listing), expected);
            assert_eq!((listing.total_files, listing.total_dirs), (4, 1));
            assert_eq!(listing.entries[1].modified_ms, 1_700_000_000_000);
            assert_eq!(listing.total_compressed_size, data.len() as u64);

            let dest = t.path().join(format!("{file}.uno"));
            extract_entry_to(&p, "docs/sub/b.txt", &dest).unwrap();
            assert_eq!(fs::read(&dest).unwrap(), b"mundo");

            let out = t.path().join(format!("{file}.todo"));
            let r = extract_all(&p, &out).unwrap();
            assert_eq!((r.extracted_files, r.total_bytes), (4, 4 + 5 + 5 + 4));
            assert_eq!(fs::read(out.join(&long)).unwrap(), b"largo");
            assert_eq!(fs::read(out.join(&pax_path)).unwrap(), b"pax!");
            assert!(!out.join("enlace").exists());
        }
    }

    #[test]
    fn tar_con_ruta_insegura_o_cabecera_rota() {
        let t = tempfile::tempdir().unwrap();
        let mut tar = Vec::new();
        tar_file(&mut tar, "../../fuera.txt", b"x");
        tar.extend_from_slice(&[0u8; BLOCK * 2]);
        let p = t.path().join("malo.tar");
        fs::write(&p, &tar).unwrap();
        assert!(list_archive(&p).unwrap_err().contains("Ruta insegura"));

        tar[148] ^= 1; // suma de comprobación incorrecta
        fs::write(&p, &tar).unwrap();
        assert!(list_archive(&p).unwrap_err().contains("TAR no es válido"));
    }

    #[test]
    fn gz_suelto() {
        let t = tempfile::tempdir().unwrap();
        let p = t.path().join("informe.json.gz");
        fs::write(&p, gzip(b"{\"ok\":true}")).unwrap();
        let listing = list_archive(&p).unwrap();
        assert_eq!(listing.format, "gz");
        assert_eq!(paths(&listing), ["informe.json"]);
        assert_eq!(listing.entries[0].size, 11);

        let tmp = extract_entry_temp_in(&t.path().join("prev"), &p, "informe.json", &DEFAULT_LIMITS).unwrap();
        assert!(tmp.ends_with("informe.json"));
        assert_eq!(fs::read(&tmp).unwrap(), b"{\"ok\":true}");

        let out = t.path().join("todo");
        assert_eq!(extract_all(&p, &out).unwrap().extracted_files, 1);
        assert_eq!(fs::read(out.join("informe.json")).unwrap(), b"{\"ok\":true}");

        let anon = t.path().join(".gz");
        fs::write(&anon, gzip(b"x")).unwrap();
        assert_eq!(paths(&list_archive(&anon).unwrap()), ["archivo"]);
    }

    #[test]
    fn detecta_formato_por_contenido() {
        let t = tempfile::tempdir().unwrap();
        let p = t.path().join("sin-extension");
        write_zip(&p, &[("a.txt", b"a")]);
        assert_eq!(list_archive(&p).unwrap().format, "zip");
        fs::write(&p, b"texto plano").unwrap();
        assert!(list_archive(&p).unwrap_err().contains("no soportado"));
    }

    #[test]
    fn limites_anti_bomba() {
        let t = tempfile::tempdir().unwrap();
        let z = t.path().join("bomba.zip");
        let zeros = vec![0u8; 4096];
        write_zip(&z, &[("a.bin", &zeros), ("b.bin", &zeros), ("c.bin", &zeros)]);

        let small_file = Limits { max_entries: 10, max_file: 1000, max_total: 100_000 };
        let err = extract_entry_to_with(&z, "a.bin", &t.path().join("a.bin"), &small_file).unwrap_err();
        assert!(err.contains("límite") && err.contains("por archivo"), "{err}");
        assert!(!t.path().join("a.bin").exists());
        assert_eq!(fs::read_dir(t.path()).unwrap().count(), 1, "no deja temporales");

        let small_total = Limits { max_entries: 10, max_file: 5000, max_total: 10_000 };
        let err = extract_all_with(&z, &t.path().join("todo"), &small_total).unwrap_err();
        assert!(err.contains("límite total"), "{err}");

        let few = Limits { max_entries: 2, ..DEFAULT_LIMITS };
        assert!(list_archive_with(&z, &few).unwrap_err().contains("más de 2 entradas"));

        // Mismo límite en streaming para TAR.GZ.
        let mut tar = Vec::new();
        tar_file(&mut tar, "grande.bin", &zeros);
        tar.extend_from_slice(&[0u8; BLOCK * 2]);
        let tg = t.path().join("bomba.tgz");
        fs::write(&tg, gzip(&tar)).unwrap();
        let err = extract_entry_to_with(&tg, "grande.bin", &t.path().join("g.bin"), &small_file).unwrap_err();
        assert!(err.contains("por archivo"), "{err}");
    }
}
