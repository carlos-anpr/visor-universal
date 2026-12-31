use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::BTreeSet;
use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};

use crate::error::{IoContext, PluginError, Result};
use crate::manifest::{
    normalize_extension, normalize_relative_path, validate_plugin_id, PluginManifest, MANIFEST_FILE,
};

/// Límite de tamaño descomprimido de un paquete (protección anti zip-bomb).
const MAX_UNCOMPRESSED_BYTES: u64 = 1024 * 1024 * 1024;
const MAX_ENTRIES: usize = 20_000;

/// Información de un plugin instalado (se envía tal cual al frontend).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InstalledPluginInfo {
    pub manifest: PluginManifest,
    pub enabled: bool,
    pub install_dir: String,
    pub bundled: bool,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct RegistryState {
    #[serde(default)]
    disabled: BTreeSet<String>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct BundledMarker {
    /// Plugins integrados que ya se auto-instalaron alguna vez.
    #[serde(default)]
    installed: BTreeSet<String>,
}

/// `UV_DATA_DIR` o `%APPDATA%\VisorUniversal`.
pub fn default_data_dir() -> PathBuf {
    if let Some(d) = std::env::var_os("UV_DATA_DIR").filter(|v| !v.is_empty()) {
        return PathBuf::from(d);
    }
    dirs::data_dir()
        .or_else(|| std::env::var_os("APPDATA").map(PathBuf::from))
        .unwrap_or_else(|| std::env::temp_dir())
        .join("VisorUniversal")
}

/// Registro de plugins en disco. No guarda caché: cada operación lee el disco,
/// así que es seguro tener varias instancias apuntando al mismo directorio.
#[derive(Debug, Clone)]
pub struct PluginRegistry {
    data_dir: PathBuf,
}

impl PluginRegistry {
    pub fn new(data_dir: impl Into<PathBuf>) -> Result<Self> {
        let r = Self {
            data_dir: data_dir.into(),
        };
        fs::create_dir_all(r.plugins_dir()).ctx(r.plugins_dir())?;
        Ok(r)
    }

    /// Registro en el directorio por defecto (`UV_DATA_DIR` o `%APPDATA%`).
    pub fn from_env() -> Result<Self> {
        Self::new(default_data_dir())
    }

    pub fn data_dir(&self) -> &Path {
        &self.data_dir
    }
    pub fn plugins_dir(&self) -> PathBuf {
        self.data_dir.join("plugins")
    }
    fn state_path(&self) -> PathBuf {
        self.data_dir.join("plugins-state.json")
    }
    fn marker_path(&self) -> PathBuf {
        self.data_dir.join("bundled-installed.json")
    }

    /// `<plugins_dir>/<id>` (valida el id; no comprueba existencia).
    pub fn plugin_dir(&self, plugin_id: &str) -> Result<PathBuf> {
        validate_plugin_id(plugin_id)?;
        Ok(self.plugins_dir().join(plugin_id))
    }

    // ---------- estado ----------

    fn load_state(&self) -> RegistryState {
        read_json(&self.state_path()).unwrap_or_default()
    }
    fn save_state(&self, s: &RegistryState) -> Result<()> {
        write_json_atomic(&self.state_path(), s)
    }
    fn load_marker(&self) -> BundledMarker {
        read_json(&self.marker_path()).unwrap_or_default()
    }
    fn save_marker(&self, m: &BundledMarker) -> Result<()> {
        write_json_atomic(&self.marker_path(), m)
    }

    fn info_for(&self, dir: &Path, manifest: PluginManifest, state: &RegistryState, marker: &BundledMarker) -> InstalledPluginInfo {
        InstalledPluginInfo {
            enabled: !state.disabled.contains(&manifest.id),
            bundled: marker.installed.contains(&manifest.id),
            install_dir: dir.to_string_lossy().into_owned(),
            manifest,
        }
    }

    // ---------- consulta ----------

    /// Escanea `<plugins_dir>/*/manifest.json`, ordenado por nombre.
    /// Ignora carpetas temporales y manifiestos inválidos.
    pub fn list_plugins(&self) -> Result<Vec<InstalledPluginInfo>> {
        let state = self.load_state();
        let marker = self.load_marker();
        let mut out = Vec::new();
        let dir = self.plugins_dir();
        let rd = match fs::read_dir(&dir) {
            Ok(rd) => rd,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(out),
            Err(e) => return Err(PluginError::Io { path: dir, source: e }),
        };
        for ent in rd.flatten() {
            let name = ent.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') || !ent.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                continue;
            }
            let path = ent.path();
            match PluginManifest::from_dir(&path) {
                // La carpeta debe coincidir con el id para que el protocolo uvplugin funcione.
                Ok(m) if m.id == name => out.push(self.info_for(&path, m, &state, &marker)),
                _ => continue,
            }
        }
        out.sort_by(|a, b| {
            a.manifest
                .name
                .to_lowercase()
                .cmp(&b.manifest.name.to_lowercase())
                .then_with(|| a.manifest.id.cmp(&b.manifest.id))
        });
        Ok(out)
    }

    pub fn get_plugin(&self, plugin_id: &str) -> Result<InstalledPluginInfo> {
        let dir = self.plugin_dir(plugin_id)?;
        if !dir.join(MANIFEST_FILE).is_file() {
            return Err(PluginError::NotInstalled(plugin_id.to_string()));
        }
        let m = PluginManifest::from_dir(&dir)?;
        Ok(self.info_for(&dir, m, &self.load_state(), &self.load_marker()))
    }

    pub fn resolve_for_extension(&self, ext: &str) -> Result<Option<InstalledPluginInfo>> {
        let ext = normalize_extension(ext);
        if ext.is_empty() {
            return Ok(None);
        }
        Ok(self
            .list_plugins()?
            .into_iter()
            .find(|p| p.enabled && p.manifest.handles_extension(&ext)))
    }

    /// Plugin para un archivo: por extensión y, si nadie la reclama, por contenido de texto.
    pub fn resolve_for_path(&self, path: impl AsRef<Path>) -> Result<Option<InstalledPluginInfo>> {
        let path = path.as_ref();
        let ext = path.extension().map(|e| normalize_extension(&e.to_string_lossy())).unwrap_or_default();
        if let Some(plugin) = self.resolve_for_extension(&ext)? {
            return Ok(Some(plugin));
        }
        // Un plugin desactivado que conoce la extensión tiene prioridad: la interfaz ofrece activarlo.
        if !ext.is_empty() && self.list_plugins()?.iter().any(|p| p.manifest.handles_extension(&ext)) {
            return Ok(None);
        }
        // Extensión desconocida o ausente: si el contenido es texto, lo abre el visor de texto.
        if crate::text_sniff::is_text_file(path) {
            return self.resolve_for_extension("txt");
        }
        Ok(None)
    }

    // ---------- gestión ----------

    pub fn set_enabled(&self, plugin_id: &str, enabled: bool) -> Result<InstalledPluginInfo> {
        self.get_plugin(plugin_id)?;
        let mut s = self.load_state();
        if enabled {
            s.disabled.remove(plugin_id);
        } else {
            s.disabled.insert(plugin_id.to_string());
        }
        self.save_state(&s)?;
        self.get_plugin(plugin_id)
    }

    pub fn uninstall(&self, plugin_id: &str) -> Result<()> {
        let dir = self.plugin_dir(plugin_id)?;
        if !dir.exists() {
            return Err(PluginError::NotInstalled(plugin_id.to_string()));
        }
        remove_dir_all_robust(&dir)?;
        let mut s = self.load_state();
        if s.disabled.remove(plugin_id) {
            self.save_state(&s)?;
        }
        Ok(())
    }

    /// Instala un `.uvplugin` (ZIP). Validación anti Zip-Slip completa antes de
    /// escribir nada; instalación atómica (carpeta temporal + intercambio).
    pub fn install_from_zip(&self, zip_path: impl AsRef<Path>) -> Result<InstalledPluginInfo> {
        let zip_path = zip_path.as_ref();
        let file = fs::File::open(zip_path).ctx(zip_path)?;
        let mut archive = zip::ZipArchive::new(file)?;
        let plan = plan_zip_extraction(&mut archive)?;

        let staging = self.new_staging_dir()?;
        let res = (|| -> Result<PluginManifest> {
            for (idx, rel) in &plan.files {
                let mut f = archive.by_index(*idx)?;
                let dest = staging.join(rel);
                if let Some(parent) = dest.parent() {
                    fs::create_dir_all(parent).ctx(parent)?;
                }
                let mut out = fs::File::create(&dest).ctx(&dest)?;
                // Límite real (no confiar en el tamaño declarado en la cabecera).
                let mut limited = (&mut f).take(MAX_UNCOMPRESSED_BYTES + 1);
                let n = std::io::copy(&mut limited, &mut out).ctx(&dest)?;
                if n > MAX_UNCOMPRESSED_BYTES {
                    return Err(PluginError::InvalidPackage("el paquete es demasiado grande".into()));
                }
            }
            for d in &plan.dirs {
                let p = staging.join(d);
                fs::create_dir_all(&p).ctx(&p)?;
            }
            let m = PluginManifest::from_dir(&staging)?;
            check_referenced_files(&staging, &m)?;
            prepare_linux_backends(&staging, &m)?;
            Ok(m)
        })();
        match res {
            Ok(m) => self.commit_staging(staging, m),
            Err(e) => {
                let _ = fs::remove_dir_all(&staging);
                Err(e)
            }
        }
    }

    /// Instala copiando una carpeta que contiene `manifest.json`.
    pub fn install_from_dir(&self, src_dir: impl AsRef<Path>) -> Result<InstalledPluginInfo> {
        let src_dir = src_dir.as_ref();
        let m = PluginManifest::from_dir(src_dir)?;
        check_referenced_files(src_dir, &m)?;

        let target = self.plugin_dir(&m.id)?;
        if let (Ok(a), Ok(b)) = (src_dir.canonicalize(), target.canonicalize()) {
            if a == b {
                // Ya está instalado desde esa misma carpeta.
                return self.get_plugin(&m.id);
            }
        }
        let staging = self.new_staging_dir()?;
        if let Err(e) = copy_dir_recursive(src_dir, &staging, 0)
            .and_then(|()| prepare_linux_backends(&staging, &m))
        {
            let _ = fs::remove_dir_all(&staging);
            return Err(e);
        }
        self.commit_staging(staging, m)
    }

    /// Instala plugins integrados (`.uvplugin` o carpetas con `manifest.json`)
    /// encontrados en `search_dirs`. Devuelve los ids instalados/actualizados.
    ///
    /// - Si nunca se auto-instaló (no está en `bundled-installed.json`) → se instala.
    /// - Si ya se auto-instaló y el usuario lo desinstaló → se respeta y no se reinstala.
    /// - Si sigue instalado y la versión integrada es más nueva → se actualiza; nunca se rebaja.
    /// - Si hay varios paquetes del mismo plugin, cuenta el más nuevo.
    pub fn ensure_bundled_plugins(&self, search_dirs: &[PathBuf]) -> Result<Vec<String>> {
        let mut marker = self.load_marker();
        let mut done = Vec::new();
        let mut newest: Vec<(Candidate, PluginManifest)> = Vec::new();
        for cand in find_bundled_candidates(search_dirs) {
            let Ok(manifest) = cand.read_manifest() else { continue };
            match newest.iter_mut().find(|(_, m)| m.id == manifest.id) {
                // A igual versión, la primera ruta de búsqueda tiene prioridad.
                Some(best) if compare_versions(&manifest.version, &best.1.version).is_gt() => *best = (cand, manifest),
                Some(_) => {}
                None => newest.push((cand, manifest)),
            }
        }
        for (cand, manifest) in newest {
            let installed = self.get_plugin(&manifest.id).ok();
            let already_marked = marker.installed.contains(&manifest.id);
            let should_install = match (&installed, already_marked) {
                (None, false) => true,
                (None, true) => false, // desinstalado a propósito por el usuario
                (Some(i), true) => match compare_versions(&manifest.version, &i.manifest.version) {
                    Ordering::Greater => true,
                    Ordering::Equal => i.manifest != manifest,
                    Ordering::Less => false,
                },
                (Some(_), false) => false, // instalado manualmente: no lo pisamos
            };
            if should_install {
                let r = match &cand {
                    Candidate::Zip(p) => self.install_from_zip(p),
                    Candidate::Dir(p) => self.install_from_dir(p),
                };
                if r.is_err() {
                    continue;
                }
                done.push(manifest.id.clone());
                marker.installed.insert(manifest.id.clone());
            }
        }
        if !done.is_empty() {
            self.save_marker(&marker)?;
        }
        Ok(done)
    }

    // ---------- internos ----------

    fn new_staging_dir(&self) -> Result<PathBuf> {
        let pd = self.plugins_dir();
        fs::create_dir_all(&pd).ctx(&pd)?;
        let td = tempfile::Builder::new()
            .prefix(".uvtmp-")
            .tempdir_in(&pd)
            .ctx(&pd)?;
        Ok(td.keep())
    }

    /// Sustituye `<plugins_dir>/<id>` por `staging` de forma (casi) atómica.
    fn commit_staging(&self, staging: PathBuf, m: PluginManifest) -> Result<InstalledPluginInfo> {
        let target = match self.plugin_dir(&m.id) {
            Ok(t) => t,
            Err(e) => {
                let _ = fs::remove_dir_all(&staging);
                return Err(e);
            }
        };
        let mut backup = None;
        if target.exists() {
            let b = self.plugins_dir().join(format!(".uvold-{}-{}", m.id, unique_suffix()));
            if let Err(e) = rename_retry(&target, &b) {
                let _ = fs::remove_dir_all(&staging);
                return Err(PluginError::Io { path: target, source: e });
            }
            backup = Some(b);
        }
        if let Err(e) = rename_retry(&staging, &target) {
            if let Some(b) = &backup {
                let _ = rename_retry(b, &target);
            }
            let _ = fs::remove_dir_all(&staging);
            return Err(PluginError::Io { path: target, source: e });
        }
        if let Some(b) = backup {
            let _ = remove_dir_all_robust(&b);
        }
        self.get_plugin(&m.id)
    }
}

// ---------- ZIP ----------

struct ZipPlan {
    files: Vec<(usize, PathBuf)>,
    dirs: Vec<PathBuf>,
}

fn is_symlink_entry(f: &zip::read::ZipFile<'_, impl Read>) -> bool {
    f.unix_mode().map(|m| m & 0o170000 == 0o120000).unwrap_or(false)
}

/// Valida TODAS las entradas antes de extraer nada y calcula su destino.
fn plan_zip_extraction<R: Read + std::io::Seek>(archive: &mut zip::ZipArchive<R>) -> Result<ZipPlan> {
    if archive.len() > MAX_ENTRIES {
        return Err(PluginError::InvalidPackage("demasiadas entradas".into()));
    }
    let mut entries: Vec<(usize, String, bool)> = Vec::new();
    let mut total: u64 = 0;
    for i in 0..archive.len() {
        let f = archive.by_index(i)?;
        let raw = f.name().map_err(|_| PluginError::InvalidPackage("nombre de entrada no válido".into()))?.to_string();
        if is_symlink_entry(&f) {
            return Err(PluginError::UnsafePath(format!("{raw} (enlace simbólico)")));
        }
        let is_dir = f.is_dir();
        let trimmed = raw.trim_end_matches('/');
        if trimmed.is_empty() {
            continue;
        }
        let rel = normalize_relative_path(trimmed).map_err(|_| PluginError::UnsafePath(raw.clone()))?;
        // Defensa adicional con la propia comprobación del crate zip.
        if f.enclosed_name().is_none() {
            return Err(PluginError::UnsafePath(raw));
        }
        total = total.saturating_add(f.size());
        if total > MAX_UNCOMPRESSED_BYTES {
            return Err(PluginError::InvalidPackage("el paquete es demasiado grande".into()));
        }
        entries.push((i, rel, is_dir));
    }

    // ¿manifest.json en la raíz o dentro de una única carpeta raíz?
    let has_root_manifest = entries.iter().any(|(_, r, d)| !d && r == MANIFEST_FILE);
    let mut prefix: Option<String> = None;
    if !has_root_manifest {
        let tops: BTreeSet<&str> = entries.iter().map(|(_, r, _)| r.split('/').next().unwrap_or("")).collect();
        if tops.len() == 1 {
            let top = (*tops.iter().next().unwrap()).to_string();
            let want = format!("{top}/{MANIFEST_FILE}");
            if entries.iter().any(|(_, r, d)| !d && *r == want) {
                prefix = Some(format!("{top}/"));
            }
        }
        if prefix.is_none() {
            return Err(PluginError::InvalidPackage("no contiene manifest.json en la raíz".into()));
        }
    }

    let mut plan = ZipPlan { files: Vec::new(), dirs: Vec::new() };
    let mut seen = BTreeSet::new();
    for (i, rel, is_dir) in entries {
        let rel = match &prefix {
            Some(p) => match rel.strip_prefix(p.as_str()) {
                Some(r) => r.to_string(),
                None => continue, // la propia carpeta raíz
            },
            None => rel,
        };
        if rel.is_empty() {
            continue;
        }
        let pb = PathBuf::from(&rel);
        // Último candado: solo componentes normales.
        if !pb.components().all(|c| matches!(c, Component::Normal(_))) {
            return Err(PluginError::UnsafePath(rel));
        }
        if is_dir {
            plan.dirs.push(pb);
        } else {
            if !seen.insert(rel.to_ascii_lowercase()) {
                return Err(PluginError::InvalidPackage(format!("entrada duplicada «{rel}»")));
            }
            plan.files.push((i, pb));
        }
    }
    Ok(plan)
}

fn check_referenced_files(dir: &Path, m: &PluginManifest) -> Result<()> {
    let mut paths = vec![m.entry.clone()];
    paths.extend(m.styles.iter().cloned());
    for p in paths {
        if !dir.join(&p).is_file() {
            return Err(PluginError::InvalidPackage(format!("falta el archivo «{p}» declarado en el manifiesto")));
        }
    }
    Ok(())
}

fn prepare_linux_backends(dir: &Path, manifest: &PluginManifest) -> Result<()> {
    for relative in manifest.backend.iter().flat_map(|backend| backend.linux_executables()) {
        let path = dir.join(relative);
        if !path.is_file() {
            return Err(PluginError::InvalidPackage(format!(
                "falta el backend Linux «{relative}» declarado en el manifiesto"
            )));
        }
        #[cfg(target_os = "linux")]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).ctx(&path)?;
        }
    }
    Ok(())
}

// ---------- plugins integrados ----------

enum Candidate {
    Zip(PathBuf),
    Dir(PathBuf),
}

impl Candidate {
    fn read_manifest(&self) -> Result<PluginManifest> {
        match self {
            Candidate::Dir(d) => PluginManifest::from_dir(d),
            Candidate::Zip(z) => {
                let f = fs::File::open(z).ctx(z)?;
                let mut a = zip::ZipArchive::new(f)?;
                let plan = plan_zip_extraction(&mut a)?;
                let idx = plan
                    .files
                    .iter()
                    .find(|(_, p)| p == Path::new(MANIFEST_FILE))
                    .map(|(i, _)| *i)
                    .ok_or_else(|| PluginError::InvalidPackage("sin manifest.json".into()))?;
                let mut buf = Vec::new();
                a.by_index(idx)?.read_to_end(&mut buf).ctx(z)?;
                PluginManifest::from_json_bytes(&buf)
            }
        }
    }
}

fn is_package_file(p: &Path) -> bool {
    p.is_file()
        && p.extension()
            .map(|e| e.eq_ignore_ascii_case("uvplugin"))
            .unwrap_or(false)
}

/// Compara versiones por sus números («1.10.0» > «1.9.2»); una versión previa («1.2.0-beta») va antes que la final.
fn compare_versions(a: &str, b: &str) -> Ordering {
    let parse = |v: &str| {
        let v = v.trim().trim_start_matches(['v', 'V']).split('+').next().unwrap_or_default().to_string();
        let (core, pre) = match v.split_once('-') {
            Some((core, pre)) => (core.to_string(), Some(pre.to_string())),
            None => (v, None),
        };
        let mut numbers: Vec<u64> = core.split('.').map(|n| n.parse().unwrap_or(0)).collect();
        while numbers.last() == Some(&0) {
            numbers.pop();
        }
        (numbers, pre)
    };
    let ((na, pa), (nb, pb)) = (parse(a), parse(b));
    na.cmp(&nb).then_with(|| match (pa, pb) {
        (None, None) => Ordering::Equal,
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some(x), Some(y)) => x.cmp(&y),
    })
}

fn find_bundled_candidates(search_dirs: &[PathBuf]) -> Vec<Candidate> {
    let mut out = Vec::new();
    for d in search_dirs {
        if is_package_file(d) {
            out.push(Candidate::Zip(d.clone()));
            continue;
        }
        if !d.is_dir() {
            continue;
        }
        if d.join(MANIFEST_FILE).is_file() {
            out.push(Candidate::Dir(d.clone()));
            continue;
        }
        let mut ents: Vec<PathBuf> = match fs::read_dir(d) {
            Ok(rd) => rd.flatten().map(|e| e.path()).collect(),
            Err(_) => continue,
        };
        ents.sort();
        for p in ents {
            if is_package_file(&p) {
                out.push(Candidate::Zip(p));
            } else if p.is_dir() && p.join(MANIFEST_FILE).is_file() {
                out.push(Candidate::Dir(p));
            }
        }
    }
    out
}

// ---------- utilidades de FS ----------

fn read_json<T: for<'de> Deserialize<'de>>(p: &Path) -> Option<T> {
    let b = fs::read(p).ok()?;
    serde_json::from_slice(&b).ok()
}

fn write_json_atomic<T: Serialize>(p: &Path, v: &T) -> Result<()> {
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).ctx(parent)?;
    }
    let data = serde_json::to_vec_pretty(v)?;
    let tmp = p.with_extension("json.uvtmp");
    fs::write(&tmp, &data).ctx(&tmp)?;
    if let Err(e) = rename_retry(&tmp, p) {
        let _ = fs::remove_file(&tmp);
        return Err(PluginError::Io { path: p.to_path_buf(), source: e });
    }
    Ok(())
}

fn unique_suffix() -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let n = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("{}-{n}", std::process::id())
}

/// `rename` con reintentos (en Windows antivirus/indexador pueden bloquear un momento).
pub(crate) fn rename_retry(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut last = None;
    for i in 0..10 {
        match fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(e) => {
                last = Some(e);
                std::thread::sleep(std::time::Duration::from_millis(20 * (i + 1)));
            }
        }
    }
    Err(last.unwrap())
}

fn remove_dir_all_robust(p: &Path) -> Result<()> {
    let mut last = None;
    for i in 0..5 {
        match fs::remove_dir_all(p) {
            Ok(()) => return Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) => {
                last = Some(e);
                std::thread::sleep(std::time::Duration::from_millis(50 * (i + 1)));
            }
        }
    }
    Err(PluginError::Io { path: p.to_path_buf(), source: last.unwrap() })
}

fn copy_dir_recursive(src: &Path, dst: &Path, depth: usize) -> Result<()> {
    if depth > 32 {
        return Err(PluginError::InvalidPackage("estructura de carpetas demasiado profunda".into()));
    }
    fs::create_dir_all(dst).ctx(dst)?;
    for ent in fs::read_dir(src).ctx(src)? {
        let ent = ent.ctx(src)?;
        let ft = ent.file_type().ctx(ent.path())?;
        if ft.is_symlink() {
            continue; // nunca seguir enlaces simbólicos
        }
        let to = dst.join(ent.file_name());
        if ft.is_dir() {
            copy_dir_recursive(&ent.path(), &to, depth + 1)?;
        } else if ft.is_file() {
            fs::copy(ent.path(), &to).ctx(ent.path())?;
            #[cfg(target_os = "linux")]
            {
                use std::os::unix::fs::PermissionsExt;
                let permissions = fs::metadata(&to).ctx(&to)?.permissions();
                if permissions.mode() & 0o7111 != 0 {
                    fs::set_permissions(&to, fs::Permissions::from_mode(permissions.mode() & 0o666)).ctx(&to)?;
                }
            }
        }
    }
    Ok(())
}
