use super::*;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use zip::write::SimpleFileOptions;

fn manifest_json(id: &str, version: &str, exts: &[&str]) -> String {
    serde_json::json!({
        "apiVersion": "1.0",
        "id": id,
        "name": format!("Plugin {id}"),
        "version": version,
        "description": "prueba",
        "author": "tests",
        "extensions": exts,
        "mimeTypes": ["application/pdf"],
        "entry": "viewer.js",
        "styles": ["viewer.css"],
        "capabilities": ["read", "write"],
        "backend": null
    })
    .to_string()
}

fn write_zip(path: &Path, entries: &[(&str, &[u8])]) {
    let f = fs::File::create(path).unwrap();
    let mut z = zip::ZipWriter::new(f);
    let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for (name, data) in entries {
        z.start_file(*name, opts).unwrap();
        z.write_all(data).unwrap();
    }
    z.finish().unwrap();
}

fn plugin_zip(dir: &Path, id: &str, version: &str) -> PathBuf {
    let p = dir.join(format!("{id}-{version}.uvplugin"));
    let m = manifest_json(id, version, &["pdf"]);
    write_zip(
        &p,
        &[
            ("manifest.json", m.as_bytes()),
            ("viewer.js", format!("export default function createPlugin(){{}} // {version}").as_bytes()),
            ("viewer.css", b".uvpdf-root{}"),
            ("assets/pdf.worker.mjs", b"// worker"),
        ],
    );
    p
}

fn plugin_dir_src(dir: &Path, id: &str, version: &str) -> PathBuf {
    let p = dir.join(format!("src-{id}"));
    fs::create_dir_all(p.join("sub")).unwrap();
    fs::write(p.join("manifest.json"), manifest_json(id, version, &["pdf"])).unwrap();
    fs::write(p.join("viewer.js"), "export default 1").unwrap();
    fs::write(p.join("viewer.css"), "").unwrap();
    fs::write(p.join("sub/a.json"), "{}").unwrap();
    p
}

fn registry() -> (tempfile::TempDir, PluginRegistry) {
    let t = tempfile::tempdir().unwrap();
    let r = PluginRegistry::new(t.path().join("data")).unwrap();
    (t, r)
}

// ---------------- manifiestos ----------------

#[test]
fn manifest_valido_y_normalizado() {
    let json = serde_json::json!({
        "apiVersion": "1.0", "id": "visor.pdf", "name": "Visor PDF", "version": "1.0.0",
        "extensions": [".PDF", "pdf", " Ppt "], "mimeTypes": ["application/pdf"],
        "entry": "./viewer.js", "styles": ["css/viewer.css"], "capabilities": ["read", "search"]
    })
    .to_string();
    let m = PluginManifest::from_json_str(&json).unwrap();
    assert_eq!(m.extensions, vec!["pdf", "ppt"]);
    assert_eq!(m.entry, "viewer.js");
    assert_eq!(m.mime_types, vec!["application/pdf"]);
    assert!(m.handles_extension(".Pdf"));
    // Serializa en camelCase según ARCHITECTURE.md
    let v = serde_json::to_value(&m).unwrap();
    assert_eq!(v["apiVersion"], "1.0");
    assert!(v.get("mimeTypes").is_some());
    assert!(v.get("api_version").is_none());
}

#[test]
fn manifest_api_version_incorrecta() {
    let j = manifest_json("visor.pdf", "1", &["pdf"]).replace("\"1.0\"", "\"2.0\"");
    assert!(matches!(PluginManifest::from_json_str(&j), Err(PluginError::InvalidManifest(_))));
}

#[test]
fn manifest_ids_maliciosos() {
    for bad in ["../evil", "a/b", "AB.pdf", "ab", "x..y", ".hidden", "trail.", "con espacio", "a\\b",
        &"a".repeat(65)] {
        assert!(validate_plugin_id(bad).is_err(), "debería rechazar {bad:?}");
        let j = manifest_json("visor.pdf", "1", &["pdf"]).replace("visor.pdf", &bad.replace('\\', "\\\\"));
        assert!(PluginManifest::from_json_str(&j).is_err(), "manifest con id {bad:?}");
    }
    for good in ["visor.pdf", "abc", "my-plugin_2", &"a".repeat(64)] {
        assert!(validate_plugin_id(good).is_ok(), "debería aceptar {good:?}");
    }
}

#[test]
fn manifest_entry_con_path_traversal() {
    for bad in ["../viewer.js", "/etc/passwd", "C:\\x.js", "C:/x.js", "a/../../b.js", "a\\b.js", "", "a//b.js"] {
        let j = manifest_json("visor.pdf", "1", &["pdf"])
            .replace("\"viewer.js\"", &serde_json::to_string(bad).unwrap());
        assert!(PluginManifest::from_json_str(&j).is_err(), "entry {bad:?} debería rechazarse");
    }
}

#[test]
fn manifest_campos_vacios_y_capacidades() {
    let base = manifest_json("visor.pdf", "1", &["pdf"]);
    assert!(PluginManifest::from_json_str(&base.replace("Plugin visor.pdf", " ")).is_err());
    assert!(PluginManifest::from_json_str(&manifest_json("visor.pdf", "", &["pdf"])).is_err());
    assert!(PluginManifest::from_json_str(&manifest_json("visor.pdf", "1", &[])).is_err());
    assert!(PluginManifest::from_json_str(&manifest_json("visor.pdf", "1", &["."])).is_err());
    assert!(PluginManifest::from_json_str(&base.replace("\"write\"", "\"root\"")).is_err());
}

#[test]
fn manifest_backend_inseguro() {
    let j = manifest_json("visor.pdf", "1", &["pdf"])
        .replace("\"backend\":null", r#""backend":{"windows_x64":"../x.exe","protocol":"jsonrpc-stdio"}"#);
    assert!(PluginManifest::from_json_str(&j).is_err());
}

// ---------------- instalación ----------------

#[test]
fn instala_zip_resuelve_y_lista() {
    let (t, r) = registry();
    let z = plugin_zip(t.path(), "visor.pdf", "1.0.0");
    let info = r.install_from_zip(&z).unwrap();
    assert_eq!(info.manifest.id, "visor.pdf");
    assert!(info.enabled);
    assert!(!info.bundled);
    let dir = r.plugins_dir().join("visor.pdf");
    assert!(dir.join("viewer.js").is_file());
    assert!(dir.join("assets/pdf.worker.mjs").is_file());

    let list = r.list_plugins().unwrap();
    assert_eq!(list.len(), 1);

    let found = r.resolve_for_path("C:/docs/Informe.PDF").unwrap().unwrap();
    assert_eq!(found.manifest.id, "visor.pdf");
    assert!(r.resolve_for_extension(".pdf").unwrap().is_some());
    assert!(r.resolve_for_extension("docx").unwrap().is_none());
    assert!(r.resolve_for_path("sin_extension").unwrap().is_none());

    // No quedan carpetas temporales
    let leftovers: Vec<_> = fs::read_dir(r.plugins_dir())
        .unwrap()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().starts_with('.'))
        .collect();
    assert!(leftovers.is_empty());
}

#[test]
fn instala_zip_con_carpeta_raiz_unica() {
    let (t, r) = registry();
    let z = t.path().join("wrapped.uvplugin");
    let m = manifest_json("wrap.plugin", "1", &["txt"]);
    write_zip(
        &z,
        &[
            ("wrap/manifest.json", m.as_bytes()),
            ("wrap/viewer.js", b"x"),
            ("wrap/viewer.css", b"y"),
        ],
    );
    let info = r.install_from_zip(&z).unwrap();
    assert!(Path::new(&info.install_dir).join("viewer.js").is_file());
    assert!(!Path::new(&info.install_dir).join("wrap").exists());
}

#[test]
fn zip_slip_rechazado() {
    let (t, r) = registry();
    let m = manifest_json("evil.plugin", "1", &["pdf"]);
    for evil in ["../evil.txt", "sub/../../evil.txt", "/abs/evil.txt", "C:/evil.txt", "..\\evil.txt"] {
        let z = t.path().join("evil.uvplugin");
        write_zip(
            &z,
            &[
                ("manifest.json", m.as_bytes()),
                ("viewer.js", b"x"),
                ("viewer.css", b"y"),
                (evil, b"pwned"),
            ],
        );
        let err = r.install_from_zip(&z).unwrap_err();
        assert!(matches!(err, PluginError::UnsafePath(_)), "{evil}: {err}");
    }
    assert!(!t.path().join("evil.txt").exists());
    assert!(!t.path().join("data/evil.txt").exists());
    assert!(!r.plugins_dir().join("evil.plugin").exists());
    assert!(r.list_plugins().unwrap().is_empty());
}

#[test]
fn zip_con_symlink_rechazado() {
    let (t, r) = registry();
    let z = t.path().join("link.uvplugin");
    let f = fs::File::create(&z).unwrap();
    let mut w = zip::ZipWriter::new(f);
    let opts = SimpleFileOptions::default();
    w.start_file("manifest.json", opts).unwrap();
    w.write_all(manifest_json("link.plugin", "1", &["pdf"]).as_bytes()).unwrap();
    w.start_file("viewer.js", opts).unwrap();
    w.write_all(b"x").unwrap();
    w.start_file("viewer.css", opts).unwrap();
    w.add_symlink("evil", "/etc/passwd", opts).unwrap();
    w.finish().unwrap();
    assert!(matches!(r.install_from_zip(&z), Err(PluginError::UnsafePath(_))));
}

#[test]
fn zip_sin_manifest_o_sin_entry() {
    let (t, r) = registry();
    let z = t.path().join("a.uvplugin");
    write_zip(&z, &[("viewer.js", b"x")]);
    assert!(r.install_from_zip(&z).is_err());
    let z2 = t.path().join("b.uvplugin");
    write_zip(&z2, &[("manifest.json", manifest_json("b.plugin", "1", &["pdf"]).as_bytes())]);
    assert!(matches!(r.install_from_zip(&z2), Err(PluginError::InvalidPackage(_))));
    assert!(r.list_plugins().unwrap().is_empty());
}

#[test]
fn actualizacion_limpia_reemplaza_version() {
    let (t, r) = registry();
    r.install_from_zip(plugin_zip(t.path(), "visor.pdf", "1.0.0")).unwrap();
    let dir = r.plugins_dir().join("visor.pdf");
    fs::write(dir.join("residuo.txt"), "viejo").unwrap();
    let info = r.install_from_zip(plugin_zip(t.path(), "visor.pdf", "2.0.0")).unwrap();
    assert_eq!(info.manifest.version, "2.0.0");
    assert!(!dir.join("residuo.txt").exists(), "la actualización debe ser limpia");
    assert_eq!(r.list_plugins().unwrap().len(), 1);
}

#[test]
fn deshabilitar_habilitar_y_desinstalar() {
    let (t, r) = registry();
    r.install_from_zip(plugin_zip(t.path(), "visor.pdf", "1.0.0")).unwrap();

    let off = r.set_enabled("visor.pdf", false).unwrap();
    assert!(!off.enabled);
    assert!(r.resolve_for_extension("pdf").unwrap().is_none());
    let state: serde_json::Value =
        serde_json::from_slice(&fs::read(r.data_dir().join("plugins-state.json")).unwrap()).unwrap();
    assert_eq!(state["disabled"], serde_json::json!(["visor.pdf"]));

    let on = r.set_enabled("visor.pdf", true).unwrap();
    assert!(on.enabled);
    assert!(r.resolve_for_extension("pdf").unwrap().is_some());

    r.set_enabled("visor.pdf", false).unwrap();
    r.uninstall("visor.pdf").unwrap();
    assert!(!r.plugins_dir().join("visor.pdf").exists());
    assert!(r.list_plugins().unwrap().is_empty());
    let state: serde_json::Value =
        serde_json::from_slice(&fs::read(r.data_dir().join("plugins-state.json")).unwrap()).unwrap();
    assert_eq!(state["disabled"], serde_json::json!([]));

    assert!(matches!(r.uninstall("visor.pdf"), Err(PluginError::NotInstalled(_))));
    assert!(matches!(r.uninstall("../x"), Err(PluginError::InvalidId(_))));
    assert!(r.set_enabled("no.existe", true).is_err());
}

#[test]
fn instala_desde_carpeta() {
    let (t, r) = registry();
    let src = plugin_dir_src(t.path(), "dir.plugin", "1");
    let info = r.install_from_dir(&src).unwrap();
    assert!(Path::new(&info.install_dir).join("sub/a.json").is_file());
    // Reinstalar desde la carpeta ya instalada no la borra
    let again = r.install_from_dir(&info.install_dir).unwrap();
    assert!(Path::new(&again.install_dir).join("viewer.js").is_file());
}

#[test]
fn resolucion_prioriza_por_nombre_y_habilitado() {
    let (t, r) = registry();
    r.install_from_dir(plugin_dir_src(t.path(), "b.plugin", "1")).unwrap();
    r.install_from_dir(plugin_dir_src(t.path(), "a.plugin", "1")).unwrap();
    assert_eq!(r.resolve_for_extension("pdf").unwrap().unwrap().manifest.id, "a.plugin");
    r.set_enabled("a.plugin", false).unwrap();
    assert_eq!(r.resolve_for_extension("pdf").unwrap().unwrap().manifest.id, "b.plugin");
}

#[test]
fn plugins_integrados_respetan_desinstalacion() {
    let (t, r) = registry();
    let bundled = t.path().join("bundled");
    fs::create_dir_all(&bundled).unwrap();
    plugin_zip(&bundled, "visor.pdf", "1.0.0");
    let dirs = vec![bundled.clone(), t.path().join("no-existe")];

    assert_eq!(r.ensure_bundled_plugins(&dirs).unwrap(), vec!["visor.pdf"]);
    let info = r.get_plugin("visor.pdf").unwrap();
    assert!(info.bundled);
    // Segundo arranque: no hace nada
    assert!(r.ensure_bundled_plugins(&dirs).unwrap().is_empty());
    // El usuario lo desinstala: no se reinstala
    r.uninstall("visor.pdf").unwrap();
    assert!(r.ensure_bundled_plugins(&dirs).unwrap().is_empty());
    assert!(r.get_plugin("visor.pdf").is_err());
    // Pero puede reinstalarlo manualmente
    r.install_from_zip(bundled.join("visor.pdf-1.0.0.uvplugin")).unwrap();
    assert!(r.get_plugin("visor.pdf").is_ok());
}

#[test]
fn plugin_integrado_en_carpeta_y_actualizacion_de_version() {
    let (t, r) = registry();
    let src = plugin_dir_src(t.path(), "visor.pdf", "1.0.0");
    assert_eq!(r.ensure_bundled_plugins(&[src.clone()]).unwrap(), vec!["visor.pdf"]);
    fs::write(src.join("manifest.json"), manifest_json("visor.pdf", "1.1.0", &["pdf"])).unwrap();
    assert_eq!(r.ensure_bundled_plugins(&[src]).unwrap(), vec!["visor.pdf"]);
    assert_eq!(r.get_plugin("visor.pdf").unwrap().manifest.version, "1.1.0");
}

#[test]
fn plugin_integrado_antiguo_no_rebaja_el_instalado() {
    let (t, r) = registry();
    let (old, new) = (t.path().join("viejos"), t.path().join("nuevos"));
    fs::create_dir_all(&old).unwrap();
    fs::create_dir_all(&new).unwrap();
    plugin_zip(&old, "visor.pptx", "1.9.0");
    // Con paquetes viejos por delante, gana el más nuevo; «1.10» es mayor que «1.9».
    let recent = plugin_zip(&new, "visor.pptx", "1.10.0");
    assert_eq!(r.ensure_bundled_plugins(&[old.clone(), new]).unwrap(), vec!["visor.pptx"]);
    assert_eq!(r.get_plugin("visor.pptx").unwrap().manifest.version, "1.10.0");
    // Si sólo quedan los viejos, no se toca lo instalado.
    fs::remove_file(recent).unwrap();
    assert!(r.ensure_bundled_plugins(&[old]).unwrap().is_empty());
    assert_eq!(r.get_plugin("visor.pptx").unwrap().manifest.version, "1.10.0");
}

#[test]
fn backend_fuera_del_plugin_o_inexistente() {
    let (t, r) = registry();
    let src = plugin_dir_src(t.path(), "be.plugin", "1");
    let j = manifest_json("be.plugin", "1", &["pdf"])
        .replace("\"backend\":null", r#""backend":{"windows_x64":"bin/helper.exe","protocol":"jsonrpc-stdio"}"#);
    fs::write(src.join("manifest.json"), j).unwrap();
    let info = r.install_from_dir(&src).unwrap();
    let err = backend_host::invoke_backend(
        Path::new(&info.install_dir),
        &info.manifest,
        "ping",
        serde_json::Value::Null,
        backend_host::DEFAULT_TIMEOUT,
    )
    .unwrap_err();
    assert!(matches!(err, PluginError::Backend(_)));

    // Sin backend declarado
    let src2 = plugin_dir_src(t.path(), "nobe.plugin", "1");
    let info2 = r.install_from_dir(&src2).unwrap();
    assert!(backend_host::invoke_backend(
        Path::new(&info2.install_dir),
        &info2.manifest,
        "ping",
        serde_json::Value::Null,
        backend_host::DEFAULT_TIMEOUT
    )
    .is_err());
}

#[test]
fn data_dir_por_variable_de_entorno() {
    let t = tempfile::tempdir().unwrap();
    // Test aislado: ningún otro test lee UV_DATA_DIR.
    std::env::set_var("UV_DATA_DIR", t.path());
    assert_eq!(default_data_dir(), t.path());
    std::env::remove_var("UV_DATA_DIR");
    assert!(default_data_dir().ends_with("VisorUniversal"));
}

#[test]
fn valida_campos_de_backend_linux() {
    let base = manifest_json("linux.plugin", "1", &["pdf"]);
    let valid = base.replace(
        "\"backend\":null",
        r#""backend":{"linux_x64":"./bin/helper-x64","linux_arm64":"bin/helper-arm64"}"#,
    );
    let manifest = PluginManifest::from_json_str(&valid).unwrap();
    let backend = manifest.backend.unwrap();
    assert_eq!(
        backend.linux_executables().collect::<Vec<_>>(),
        ["bin/helper-x64", "bin/helper-arm64"]
    );
    for field in ["linux_x64", "linux_arm64"] {
        let invalid = base.replace("\"backend\":null", &format!(r#""backend":{{"{field}":"../helper"}}"#));
        assert!(matches!(PluginManifest::from_json_str(&invalid), Err(PluginError::InvalidManifest(_))));
    }
}

#[cfg(all(target_os = "linux", any(target_arch = "x86_64", target_arch = "aarch64")))]
#[test]
fn instala_y_ejecuta_backend_linux_desde_zip_y_carpeta() {
    use std::os::unix::fs::PermissionsExt;

    let (temp, registry) = registry();
    let src = plugin_dir_src(temp.path(), "linux.plugin", "1");
    let manifest = manifest_json("linux.plugin", "1", &["pdf"]).replace(
        "\"backend\":null",
        r#""backend":{"windows_x64":"bin/helper.exe","linux_x64":"bin/helper-x64","linux_arm64":"bin/helper-arm64"}"#,
    );
    let script = b"#!/bin/sh\nread -r request\nprintf '%s\\n' '{\"jsonrpc\":\"2.0\",\"id\":1,\"result\":\"pong\"}'\n";
    let x64 = "bin/helper-x64";
    let arm64 = "bin/helper-arm64";
    let asset = "viewer.js";
    fs::create_dir(src.join("bin")).unwrap();
    fs::write(src.join("manifest.json"), &manifest).unwrap();
    fs::write(src.join(x64), script).unwrap();
    fs::write(src.join(arm64), script).unwrap();
    fs::set_permissions(src.join(asset), fs::Permissions::from_mode(0o755)).unwrap();
    let package = temp.path().join("linux.uvplugin");
    write_zip(
        &package,
        &[
            ("manifest.json", manifest.as_bytes()),
            (asset, b"export default 1"),
            ("viewer.css", b""),
            (x64, script),
            (arm64, script),
        ],
    );

    let verify = |info: InstalledPluginInfo| {
        let installed = Path::new(&info.install_dir);
        let mode = |name| fs::metadata(installed.join(name)).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(x64), 0o755);
        assert_eq!(mode(arm64), 0o755);
        assert_eq!(mode(asset) & 0o111, 0);
        let selected = if cfg!(target_arch = "x86_64") { x64 } else { arm64 };
        assert_eq!(
            backend_host::resolve_backend_executable(installed, &info.manifest).unwrap(),
            installed.canonicalize().unwrap().join(selected)
        );
        assert_eq!(
            backend_host::invoke_backend(
                installed, &info.manifest, "ping", serde_json::Value::Null, std::time::Duration::from_secs(3)
            ).unwrap(),
            serde_json::json!("pong")
        );
    };
    verify(registry.install_from_zip(&package).unwrap());
    verify(registry.install_from_dir(&src).unwrap());

    fs::remove_file(src.join(arm64)).unwrap();
    assert!(matches!(registry.install_from_dir(&src), Err(PluginError::InvalidPackage(_))));
    verify(registry.get_plugin("linux.plugin").unwrap());
}

#[test]
fn texto_con_extension_desconocida_va_al_visor_de_texto() {
    let (t, r) = registry();
    r.install_from_dir(plugin_dir_src(t.path(), "visor.pdf", "1")).unwrap();
    let text = plugin_dir_src(t.path(), "visor.code", "1");
    fs::write(text.join("manifest.json"), manifest_json("visor.code", "1", &["txt"])).unwrap();
    r.install_from_dir(&text).unwrap();
    let id = |name: &str, bytes: &[u8]| {
        let path = t.path().join(name);
        fs::write(&path, bytes).unwrap();
        r.resolve_for_path(&path).unwrap().map(|p| p.manifest.id)
    };
    assert_eq!(id("notas.xyz", "año nuevo\r\n".as_bytes()).as_deref(), Some("visor.code"));
    assert_eq!(id("LEEME", b"sin extension").as_deref(), Some("visor.code"));
    assert_eq!(id("foto.xyz", b"\x89PNG\r\n\x1a\n\0\0\0\r"), None);
    assert_eq!(id("texto.pdf", b"solo texto").as_deref(), Some("visor.pdf"));
    // Con el visor de PDF desactivado se ofrece activarlo, no abrirlo como texto.
    r.set_enabled("visor.pdf", false).unwrap();
    assert_eq!(id("texto.pdf", b"solo texto"), None);
    r.set_enabled("visor.code", false).unwrap();
    assert_eq!(id("notas.xyz", b"hola"), None);
}
