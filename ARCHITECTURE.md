# Visor Universal — Arquitectura y Contrato de Plugins v1.0

Aplicación de escritorio en **Rust** (Tauri v2 + WebView2) para visualizar y editar de forma básica cualquier tipo de documento mediante **plugins instalables en caliente** (`.uvplugin` o carpeta).

---

## 1. Estructura del Repositorio

```
visor-universal/
├── Cargo.toml                   # Rust workspace: crates/plugin-core, crates/uv-pack, src-tauri
├── ARCHITECTURE.md              # Este contrato (fuente de verdad)
├── crates/
│   ├── plugin-core/             # Manifest, PluginRegistry, instalador ZIP .uvplugin, enrutador de extensiones, backend JSON-RPC
│   └── uv-pack/                 # CLI para validar y empaquetar plugins en .uvplugin
├── src-tauri/                   # Host desktop Rust (Tauri v2, protocolo uvplugin://, IPC, sesión, diálogos)
├── ui/                          # Shell de la app (HTML/TS/CSS + esbuild -> ui/dist/)
├── plugins/
│   └── visor-pdf/               # Plugin oficial Visor/Editor PDF (compila a plugins/visor-pdf/dist/)
└── test-data/                   # PDFs de prueba generados y tests de integración
```

---

## 2. Formato de Paquete de Plugin (`.uvplugin`)

Un archivo `.uvplugin` es un **ZIP estándar** cuya raíz contiene `manifest.json` y los archivos del plugin (sin subcarpeta envolvente obligatoria, aunque el instalador acepta también un único directorio raíz dentro del ZIP):

```
visor-pdf.uvplugin (ZIP)
├── manifest.json
├── viewer.js           # Módulo ES autocontenido (sin CDN ni red en runtime)
├── viewer.css          # Estilos del plugin
├── pdf.worker.mjs      # (u otros assets estáticos referenciados por el plugin)
└── bin/                # (Opcional) ejecutable nativo Rust JSON-RPC para plugins con backend
```

### Esquema `manifest.json` (API `1.0`)

```json
{
  "apiVersion": "1.0",
  "id": "visor.pdf",
  "name": "Visor PDF",
  "version": "1.0.0",
  "description": "Visor y editor básico de documentos PDF con búsqueda, vista a dos páginas y edición rápida.",
  "author": "Visor Universal",
  "extensions": ["pdf"],
  "mimeTypes": ["application/pdf"],
  "entry": "viewer.js",
  "styles": ["viewer.css"],
  "capabilities": ["read", "write", "search", "print"],
  "backend": null
}
```

- `id`: solo `[a-z0-9._-]`, 3..64 chars (se usa como carpeta en `%APPDATA%/VisorUniversal/plugins/<id>` y como host de URL `uvplugin://<id>/...`).
- `extensions`: extensiones en minúsculas **sin punto** (ej. `["pdf"]`, `["ppt", "pptx"]`).
- `entry`: ruta relativa dentro del paquete al módulo ES principal.
- `styles`: lista opcional de rutas relativas CSS.
- `capabilities`: subconjunto de `["read", "write", "search", "print", "export", "backend"]`.
- `backend` (opcional): `{ "windows_x64": "bin/helper.exe", "protocol": "jsonrpc-stdio" }` para plugins que necesiten motor nativo Rust.

### Almacenamiento e Instalación en Tiempo de Ejecución
- Directorio de plugins instalados: `%APPDATA%\VisorUniversal\plugins\<plugin-id>\` (o override vía variable de entorno `UV_DATA_DIR` para tests y modo portátil).
- Archivo de estado del registro: `%APPDATA%\VisorUniversal\plugins-state.json` (almacena `{ "disabled": ["..."] }`).
- En el primer arranque (o si `visor.pdf` no está instalado aún), el Host comprueba si existe una carpeta de plugins integrados (`bundled-plugins/` o `../plugins/visor-pdf/dist` en dev) e instala automáticamente los plugins incluidos en el directorio de plugins del usuario, quedando gestionables exactamente igual que cualquier plugin instalado manualmente (se pueden desactivar, desinstalar o reinstalar desde `.uvplugin`).

---

## 3. Protocolo Personalizado `uvplugin://`

El host Rust registra el esquema `uvplugin`:
- URL: `http://uvplugin.localhost/<plugin-id>/<relative-path>` (Nota Windows WebView2: en Tauri v2 Windows, los esquemas personalizados registrados con `register_uri_scheme_protocol("uvplugin", ...)` se mapean a `http://uvplugin.localhost/...` en el frontend!).
- **Regla importante de Tauri v2 en Windows**: El helper `pluginAssetUrl(pluginId, relPath)` en `ui/src/plugin-loader.ts` construye la URL usando `http://uvplugin.localhost/${encodeURIComponent(pluginId)}/${cleanRelPath}` (y en Linux/macOS `uvplugin://localhost/...`). El Rust protocol handler acepta ambos formatos (`/plugin-id/path` o host `plugin-id`).
- Seguridad estricta en Rust:
  - Normalizar y rechazar cualquier `..`, `\` o ruta absoluta.
  - Verificar que la ruta canónica final queda dentro de `<plugins_dir>/<plugin_id>/`.
  - Establecer `Content-Type` correcto: `.js`/`.mjs` -> `application/javascript; charset=utf-8`, `.css` -> `text/css; charset=utf-8`, `.wasm` -> `application/wasm`, `.json` -> `application/json`, `.svg` -> `image/svg+xml`, `.png` -> `image/png`, `.woff2` -> `font/woff2`, `.bcmap`/`.pfb` -> `application/octet-stream`.
  - Cabeceras `Access-Control-Allow-Origin: *` para permitir workers ES y `import()` dinámico desde el shell.

---

## 4. Comandos IPC Tauri (`src-tauri/src/commands.rs`)

Todos los comandos devuelven `Result<T, String>` y se invocan vía `window.__TAURI__.core.invoke(...)` (con `withGlobalTauri: true` habilitado en `tauri.conf.json` para máxima simplicidad y cero desajustes de bundler).

### Archivos
1. `open_file_dialog(filters: Vec<FileFilter>) -> Result<Option<String>, String>`
   - `FileFilter { name: String, extensions: Vec<String> }`
2. `save_file_dialog(default_name: Option<String>, filters: Vec<FileFilter>) -> Result<Option<String>, String>`
3. `open_plugin_package_dialog() -> Result<Option<String>, String>` (filtra `.uvplugin`, `.zip`)
4. `open_plugin_folder_dialog() -> Result<Option<String>, String>` (selecciona carpeta con `manifest.json`)
5. `read_file_bytes(path: String) -> Result<Vec<u8>, String>` (o `tauri::ipc::Response` binario — usamos `tauri::ipc::Response` para transferencia rápida de PDFs grandes sin serialización JSON de arrays de números!)
   - **Nota de rendimiento clave**: `read_file_bytes` devuelve `tauri::ipc::Response` (en JS `invoke('read_file_bytes', { path })` devuelve directamente `ArrayBuffer`!).
   - `write_file_bytes(path: String, data: Vec<u8>) -> Result<(), String>` — o aceptando `tauri::ipc::Request` raw bytes! Para simplicidad y velocidad en Tauri v2, aceptamos `write_file_base64(path: String, base64_data: String) -> Result<(), String>` (escritura atómica: escribe `<path>.uvtmp` y renombra sobre `<path>`), evitando overhead de JSON arrays de enteros y 100% compatible con `invoke`.
6. `get_file_metadata(path: String) -> Result<FileMeta, String>`
   - `FileMeta { path: String, name: String, extension: String, size: u64, modified_ms: u64 }`

### Plugins
7. `list_plugins() -> Result<Vec<InstalledPluginInfo>, String>`
   - `InstalledPluginInfo { manifest: PluginManifest, enabled: bool, install_dir: String, bundled: bool }`
8. `resolve_plugin_for_path(path: String) -> Result<Option<InstalledPluginInfo>, String>`
   - Primero por extensión. Si ningún plugin instalado la declara y el contenido es texto plano (`text_sniff`), devuelve el plugin de `txt`.
9. `install_plugin_package(package_path: String) -> Result<InstalledPluginInfo, String>`
10. `install_plugin_dir(dir_path: String) -> Result<InstalledPluginInfo, String>`
11. `uninstall_plugin(plugin_id: String) -> Result<(), String>`
12. `set_plugin_enabled(plugin_id: String, enabled: bool) -> Result<InstalledPluginInfo, String>`
13. `invoke_plugin_backend(plugin_id: String, method: String, params: serde_json::Value) -> Result<serde_json::Value, String>`

### Sesión y App
14. `get_app_state() -> Result<AppState, String>`
    - `AppState { theme: String, recent_files: Vec<String>, last_tabs: Vec<String> }`
15. `save_app_state(state: AppState) -> Result<(), String>`
16. `get_launch_args() -> Result<Vec<String>, String>` (archivos pasados por línea de comandos al abrir el ejecutable)

---

## 5. Contrato JavaScript entre Host (`ui/`) y Plugins (`plugins/*/`)

Cada plugin exporta un módulo ES en su `entry` (por defecto `viewer.js`) con una exportación por defecto o nombrada `createPlugin`:

```ts
export interface PluginHostContext {
  readonly apiVersion: "1.0";
  readonly pluginId: string;
  readonly assetBaseUrl: string; // ej. "http://uvplugin.localhost/visor.pdf/"
  readonly filePath: string;
  readonly fileName: string;
  readonly theme: "light" | "dark";

  /** Lee los bytes del documento actual (o de otro path elegido por diálogo) */
  readFile(path?: string): Promise<Uint8Array>;
  /** Guarda bytes en el documento actual o en targetPath (escritura atómica en Rust) */
  saveFile(bytes: Uint8Array, targetPath?: string): Promise<string>;
  /** Abre diálogo nativo para seleccionar otro archivo (ej. anexar PDF) */
  pickFile(filters?: Array<{ name: string; extensions: string[] }>): Promise<string | null>;
  /** Abre diálogo Guardar como... */
  pickSavePath(defaultName?: string, filters?: Array<{ name: string; extensions: string[] }>): Promise<string | null>;

  /** Rutas de las fuentes en la nube que Office ya descargó, por familia (opcional) */
  officeFonts?(families: string[]): Promise<Record<string, string[]>>;
  /** Maqueta un .docx con el motor nativo; devuelve JSON { fonts, css, pages, media } (opcional) */
  wordLayout?(bytes: Uint8Array, prefix: string): Promise<Uint8Array>;

  /** Notifica al shell si el documento tiene cambios sin guardar */
  setDirty(dirty: boolean): void;
  /** Actualiza la barra de estado del shell */
  setStatus(items: { left?: string; center?: string; right?: string }): void;
  /** Muestra una notificación toast en el shell */
  notify(message: string, level?: "info" | "success" | "warning" | "error"): void;
  /** Invoca el backend Rust opcional del plugin (si manifest.backend está definido) */
  invokeBackend<T = unknown>(method: string, params?: unknown): Promise<T>;
}

export interface PluginInstance {
  /** Guarda cambios en el archivo actual. Devuelve true si guardó. */
  save?(): Promise<boolean>;
  /** Guarda cambios en un nuevo archivo elegido por el usuario. */
  saveAs?(): Promise<boolean>;
  /** Recibe comandos del menú/atajos globales del shell */
  onCommand?(command: "find" | "goto" | "zoom-in" | "zoom-out" | "zoom-reset" | "print" | "undo" | "redo"): void;
  /** Notificación cuando cambia el tema claro/oscuro */
  onThemeChange?(theme: "light" | "dark"): void;
  /** Limpieza obligatoria al cerrar pestaña o desmontar */
  destroy(): void | Promise<void>;
}

export type PluginFactory = (
  container: HTMLElement,
  host: PluginHostContext
) => Promise<PluginInstance> | PluginInstance;
```

El plugin debe exportar `export function createPlugin(container, host)` y también `export default createPlugin`.
El contenedor `container` ocupa el 100% del área de contenido de la pestaña (`position: relative; width: 100%; height: 100%; overflow: hidden;`).
Los estilos del plugin se inyectan una única vez por `<plugin-id>` (con `<link data-uv-plugin="<id>">`) y deben usar clases con prefijo propio (ej. `.uvpdf-*`) y variables CSS del host (`--uv-bg`, `--uv-surface`, `--uv-surface-2`, `--uv-border`, `--uv-text`, `--uv-text-muted`, `--uv-accent`, `--uv-danger`) para adaptarse automáticamente a tema claro y oscuro.

---

## 6. Convenciones de Calidad
- **100% idioma español** en toda la interfaz de usuario, tooltips, diálogos y mensajes de error.
- **100% offline en tiempo de ejecución** (sin CDN ni descargas externas al abrir documentos).
- **Cero pérdida de datos**: guardado atómico, aviso antes de cerrar pestaña con cambios sin guardar (`•`).
- **Compilación limpia**: `cargo test`, `cargo build` (release/debug), `npm run build` en `ui/` y `plugins/visor-pdf/` sin errores.
