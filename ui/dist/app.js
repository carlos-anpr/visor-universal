"use strict";
(() => {
  // src/util.ts
  function escapeHtml(value) {
    return value.replace(/[&<>"']/g, (character) => {
      switch (character) {
        case "&":
          return "&amp;";
        case "<":
          return "&lt;";
        case ">":
          return "&gt;";
        case '"':
          return "&quot;";
        case "'":
          return "&#39;";
        default:
          return character;
      }
    });
  }
  var escapeAttr = escapeHtml;
  function normalizeExtension(value) {
    return value.trim().toLowerCase().replace(/^\.+/, "");
  }
  function baseName(filePath) {
    const clean = filePath.replace(/[\\/]+$/, "");
    const index = Math.max(clean.lastIndexOf("\\"), clean.lastIndexOf("/"));
    return index >= 0 ? clean.slice(index + 1) : clean;
  }
  function dirName(filePath) {
    const clean = filePath.replace(/[\\/]+$/, "");
    const index = Math.max(clean.lastIndexOf("\\"), clean.lastIndexOf("/"));
    if (index <= 0) {
      return "";
    }
    return clean.slice(0, index);
  }
  function extensionOf(filePath) {
    const name = baseName(filePath);
    const index = name.lastIndexOf(".");
    if (index <= 0) {
      return "";
    }
    return normalizeExtension(name.slice(index + 1));
  }
  function extensionLabel(extension) {
    return extension ? `.${extension}` : "sin extensión";
  }
  function samePath(a, b) {
    const normalize = (value) => value.replace(/\\/g, "/").replace(/\/+$/, "");
    return normalize(a).toLowerCase() === normalize(b).toLowerCase();
  }
  function humanList(items) {
    if (items.length === 0) {
      return "";
    }
    if (items.length === 1) {
      return items[0] ?? "";
    }
    if (items.length === 2) {
      return `${items[0]} y ${items[1]}`;
    }
    return `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
  }
  function plural(count, singular, pluralForm) {
    return count === 1 ? singular : pluralForm;
  }

  // src/icons.ts
  var STROKE = 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
  function svg(paths) {
    return `<svg viewBox="0 0 24 24" ${STROKE} class="uv-icon" aria-hidden="true" focusable="false">${paths}</svg>`;
  }
  var DOC_BASE = '<path d="M7 3.5h6.5l4 4V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5z"/><path d="M13.5 3.5v4h4"/>';
  var KIND_BY_EXTENSION = {
    pdf: "pdf",
    doc: "word",
    docx: "word",
    docm: "word",
    rtf: "word",
    odt: "word",
    xls: "excel",
    xlsx: "excel",
    xlsm: "excel",
    csv: "excel",
    ods: "excel",
    ppt: "slides",
    pptx: "slides",
    pptm: "slides",
    odp: "slides",
    png: "image",
    jpg: "image",
    jpeg: "image",
    gif: "image",
    webp: "image",
    svg: "image",
    bmp: "image",
    tif: "image",
    tiff: "image",
    heic: "image",
    ico: "image",
    txt: "text",
    log: "text",
    md: "text",
    markdown: "text",
    rst: "text",
    json: "code",
    jsonc: "code",
    xml: "code",
    html: "code",
    htm: "code",
    css: "code",
    scss: "code",
    js: "code",
    mjs: "code",
    cjs: "code",
    ts: "code",
    tsx: "code",
    jsx: "code",
    py: "code",
    rs: "code",
    java: "code",
    c: "code",
    h: "code",
    cpp: "code",
    hpp: "code",
    cs: "code",
    go: "code",
    rb: "code",
    php: "code",
    sh: "code",
    ps1: "code",
    bat: "code",
    sql: "code",
    yml: "code",
    yaml: "code",
    toml: "code",
    zip: "archive",
    rar: "archive",
    "7z": "archive",
    tar: "archive",
    gz: "archive",
    bz2: "archive",
    xz: "archive",
    mp3: "audio",
    wav: "audio",
    ogg: "audio",
    flac: "audio",
    m4a: "audio",
    aac: "audio",
    mp4: "video",
    mkv: "video",
    mov: "video",
    avi: "video",
    webm: "video",
    wmv: "video",
    woff: "font",
    woff2: "font",
    ttf: "font",
    otf: "font"
  };
  var FILE_GLYPHS = {
    pdf: DOC_BASE + '<path d="M8.3 12.1h1.2c.8 0 1.4.6 1.4 1.3 0 .8-.6 1.3-1.4 1.3H8.3zM8.3 12.1v4.9"/>',
    word: DOC_BASE + '<path d="M8.3 12.1l1 4.9 1.3-3.3 1.3 3.3 1-4.9"/>',
    excel: DOC_BASE + '<path d="M8.3 12.2h6M8.3 15h6M11.3 12.2v4.9"/>',
    slides: DOC_BASE + '<rect x="8.1" y="12" width="6.8" height="4.4" rx=".7"/><path d="M12.5 16.4v1.5M10.8 17.9h3.4"/>',
    image: DOC_BASE + '<circle cx="9.6" cy="12.8" r="1"/><path d="M8.2 16.8l2.1-2.2 1.6 1.6 1.4-1.4 1.8 2"/>',
    text: DOC_BASE + '<path d="M8.3 12.4h6M8.3 15h6M8.3 17.6h4"/>',
    code: DOC_BASE + '<path d="M10.2 12.4l-1.8 1.7 1.8 1.7M13.3 12.4l1.8 1.7-1.8 1.7"/>',
    archive: DOC_BASE + '<path d="M10 12h3M10 14.2h3M11.5 12v2.2M10 16.4h3"/>',
    audio: DOC_BASE + '<path d="M9.2 17.2v-4.4l4.1-1v4.2"/><circle cx="8.3" cy="17.6" r="1.1"/><circle cx="12.4" cy="16.6" r="1.1"/>',
    video: DOC_BASE + '<rect x="7.9" y="12.1" width="6.9" height="4.9" rx="1"/><path d="M14.8 14.2l1.9-1.2v3.7l-1.9-1.2z"/>',
    font: DOC_BASE + '<path d="M8.7 17l2.7-6 2.7 6M9.8 14.8h3.2"/>',
    generic: DOC_BASE
  };
  var APP_MARK = '<svg viewBox="0 0 24 24" class="uv-icon uv-app-mark" aria-hidden="true" focusable="false"><path d="M3.9 3.7h5.15L12 19.9z" fill="currentColor" fill-opacity=".32" stroke="currentColor" stroke-width="1" stroke-linejoin="round" opacity=".92"/><path d="M20.1 3.7h-5.15L12 19.9z" fill="currentColor" fill-opacity=".72" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/><path d="M14.95 3.7 12 19.9" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" opacity=".9"/><path d="M19 0.7l.42.96.96.42-.96.42L19 3.46l-.42-.96-.96-.42.96-.42z" fill="currentColor" fill-opacity=".92"/></svg>';
  var icons = {
    appMark: APP_MARK,
    open: svg(
      '<path d="M3.5 8.6V6.4c0-.8.6-1.4 1.4-1.4h3.8L11 7.2h6.6c.8 0 1.4.6 1.4 1.4v1.2"/><path d="M3.9 9.8h16c.7 0 1.2.7 1 1.4l-1.6 6.1c-.2.7-.8 1.2-1.5 1.2H5c-.8 0-1.5-.7-1.5-1.5z"/>'
    ),
    save: svg(
      '<path d="M5.5 4h10.2L19 7.3v11.2A1.5 1.5 0 0 1 17.5 20h-12A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4z"/><path d="M8 4v5h7V4M8 13h8v7H8z"/>'
    ),
    plugins: svg(
      '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><path d="M14 17h6M17 14v6"/>'
    ),
    close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    chevronDown: svg('<path d="M6.5 9.5 12 15l5.5-5.5"/>'),
    chevronLeft: svg('<path d="M14.5 6.5 9 12l5.5 5.5"/>'),
    chevronRight: svg('<path d="M9.5 6.5 15 12l-5.5 5.5"/>'),
    info: svg(
      '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.9" r=".9" fill="currentColor" stroke="none"/>'
    ),
    success: svg('<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.7 2.7L16.4 9"/>'),
    warning: svg(
      '<path d="M10.3 4.6 2.9 17.3A1.8 1.8 0 0 0 4.4 20h15.2a1.8 1.8 0 0 0 1.6-2.7L13.7 4.6a2 2 0 0 0-3.4 0z"/><path d="M12 9v4.2"/><circle cx="12" cy="16.6" r=".9" fill="currentColor" stroke="none"/>'
    ),
    error: svg('<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>'),
    trash: svg(
      '<path d="M4 7h16"/><path d="M9.5 7V4.8c0-.4.3-.8.8-.8h3.4c.5 0 .8.4.8.8V7"/><path d="M6.3 7l.9 12.1c0 .5.5.9 1 .9h7.6c.5 0 1-.4 1-.9L17.7 7"/><path d="M10 11v5M14 11v5"/>'
    ),
    folder: svg(
      '<path d="M3.5 7.2c0-.8.6-1.4 1.4-1.4h4l1.9 1.9h7.3c.8 0 1.4.6 1.4 1.4v8.7c0 .8-.6 1.4-1.4 1.4H4.9c-.8 0-1.4-.6-1.4-1.4z"/>'
    ),
    package: svg(
      '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>'
    ),
    refresh: svg('<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4.5V11h-6.4"/>'),
    arrowRight: svg('<path d="M4.5 12h15M13.5 6l6 6-6 6"/>'),
    check: svg('<path d="M5 12.5l4.5 4.5L19 6.5"/>'),
    sun: svg(
      '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/>'
    ),
    moon: svg('<path d="M20.2 14.8A8.2 8.2 0 0 1 9.2 3.8a8.5 8.5 0 1 0 11 11z"/>'),
    fileUnknown: svg(
      '<path d="M7 3.5h6.5l4 4V19a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5z"/><path d="M13.5 3.5v4h4"/><path d="M10.2 11.4c.3-.8 1-1.3 1.9-1.3 1.1 0 1.9.8 1.9 1.8 0 1.5-1.9 1.7-1.9 3.1"/><circle cx="12.1" cy="17" r=".9" fill="currentColor" stroke="none"/>'
    )
  };
  function fileKind(extension) {
    return KIND_BY_EXTENSION[normalizeExtension(extension)] ?? "generic";
  }
  function fileKindClass(extension) {
    return `uv-kind-${fileKind(extension)}`;
  }
  function fileIconSvg(extension) {
    const glyph = FILE_GLYPHS[fileKind(extension)];
    return `<svg viewBox="0 0 24 24" ${STROKE} class="uv-file-glyph" aria-hidden="true" focusable="false">${glyph}</svg>`;
  }

  // src/ipc.ts
  function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  function asString(value, fallback = "") {
    return typeof value === "string" ? value : fallback;
  }
  function asStringArray(value) {
    return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
  }
  function asNumber(value) {
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
  }
  function hasTauri() {
    return typeof window.__TAURI__?.core?.invoke === "function";
  }
  async function invoke(command, args) {
    const api = window.__TAURI__?.core?.invoke;
    if (typeof api !== "function") {
      throw new Error(
        "La API de escritorio de Tauri no está disponible. Abre Visor Universal desde la aplicación de escritorio."
      );
    }
    return api(command, args);
  }
  async function listen(event, handler) {
    const api = window.__TAURI__?.event?.listen;
    if (typeof api !== "function") {
      return () => {
      };
    }
    try {
      return await api(event, (nativeEvent) => handler(nativeEvent.payload));
    } catch (error) {
      console.warn(`No se pudo escuchar el evento «${event}»`, error);
      return () => {
      };
    }
  }
  function toUint8Array(value) {
    if (value instanceof Uint8Array) {
      return value;
    }
    if (value instanceof ArrayBuffer) {
      return new Uint8Array(value);
    }
    if (ArrayBuffer.isView(value)) {
      return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    if (Array.isArray(value) && value.every((item) => typeof item === "number")) {
      return Uint8Array.from(value);
    }
    if (value && typeof value === "object") {
      const candidate = value;
      if (candidate.data !== void 0) {
        return toUint8Array(candidate.data);
      }
      if (candidate.buffer instanceof ArrayBuffer) {
        return new Uint8Array(candidate.buffer);
      }
      if (typeof candidate.byteLength === "number") {
        try {
          return new Uint8Array(value);
        } catch {
        }
      }
      if (typeof candidate.length === "number") {
        const items = Array.prototype.slice.call(value);
        if (items.every((item) => typeof item === "number")) {
          return Uint8Array.from(items);
        }
      }
    }
    throw new Error("El host devolvió datos binarios en un formato no reconocido.");
  }
  function bytesToBase64(bytes) {
    const chunkSize = 32 * 1024;
    const parts = [];
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      const chunk = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
      parts.push(String.fromCharCode.apply(null, chunk));
    }
    return btoa(parts.join(""));
  }
  function errorMessage(error) {
    if (typeof error === "string") {
      return error;
    }
    if (error instanceof Error) {
      return error.message;
    }
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }
  function normalizePluginInfo(raw) {
    const record = isRecord(raw) ? raw : {};
    const manifestRecord = isRecord(record.manifest) ? record.manifest : {};
    const extensions = asStringArray(manifestRecord.extensions).map(normalizeExtension).filter((extension) => extension.length > 0);
    const manifest = {
      apiVersion: asString(
        manifestRecord.apiVersion,
        asString(manifestRecord.api_version, "1.0")
      ),
      id: asString(manifestRecord.id),
      name: asString(manifestRecord.name, asString(manifestRecord.id, "Plugin")),
      version: asString(manifestRecord.version, "0.0.0"),
      description: asString(manifestRecord.description),
      author: asString(manifestRecord.author),
      extensions,
      mimeTypes: asStringArray(manifestRecord.mimeTypes ?? manifestRecord.mime_types),
      entry: asString(manifestRecord.entry, "viewer.js"),
      styles: asStringArray(manifestRecord.styles),
      capabilities: asStringArray(manifestRecord.capabilities),
      backend: manifestRecord.backend ?? null
    };
    return {
      manifest,
      enabled: record.enabled !== false,
      installDir: asString(record.installDir, asString(record.install_dir)),
      bundled: record.bundled === true
    };
  }
  function normalizeFileMeta(raw, fallbackPath) {
    const record = isRecord(raw) ? raw : {};
    const path = asString(record.path, fallbackPath);
    return {
      path,
      name: asString(record.name, baseName(path)),
      extension: normalizeExtension(asString(record.extension, extensionOf(path))),
      size: asNumber(record.size),
      modifiedMs: asNumber(record.modifiedMs ?? record.modified_ms)
    };
  }
  function fallbackFileMeta(filePath) {
    return {
      path: filePath,
      name: baseName(filePath),
      extension: extensionOf(filePath),
      size: 0,
      modifiedMs: 0
    };
  }
  function normalizeAppState(raw) {
    const record = isRecord(raw) ? raw : {};
    const rawTheme = asString(record.theme, "system");
    const theme = rawTheme === "light" || rawTheme === "dark" || rawTheme === "system" ? rawTheme : "system";
    return {
      theme,
      recentFiles: asStringArray(record.recentFiles ?? record.recent_files),
      lastTabs: asStringArray(record.lastTabs ?? record.last_tabs)
    };
  }

  // src/plugin-loader.ts
  var IS_WINDOWS = typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);
  function pluginAssetUrl(pluginId, relPath) {
    const encodedId = encodeURIComponent(pluginId);
    const clean = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
    const encodedPath = clean.split("/").filter((segment) => segment.length > 0).map((segment) => encodeURIComponent(segment)).join("/");
    const suffix = encodedPath ? `/${encodedPath}` : "/";
    return IS_WINDOWS ? `http://uvplugin.localhost/${encodedId}${suffix}` : `uvplugin://localhost/${encodedId}${suffix}`;
  }
  var cacheEpochs = /* @__PURE__ */ new Map();
  function invalidatePluginCache(pluginId) {
    const now = Date.now();
    if (pluginId) {
      cacheEpochs.set(pluginId, now);
      return;
    }
    for (const id of cacheEpochs.keys()) {
      cacheEpochs.set(id, now);
    }
  }
  function epochFor(pluginId) {
    return cacheEpochs.get(pluginId) ?? 0;
  }
  var PluginLoader = class {
    constructor() {
      this.factories = /* @__PURE__ */ new Map();
      this.factoryPromises = /* @__PURE__ */ new Map();
      this.styleSignatures = /* @__PURE__ */ new Map();
      this.stylePromises = /* @__PURE__ */ new Map();
    }
    async instantiate(info, container, host) {
      const manifest = info.manifest;
      const [, factory] = await Promise.all([
        this.ensureStyles(info),
        this.loadFactory(info)
      ]);
      let instance;
      try {
        instance = await factory(container, host);
      } catch (error) {
        throw new Error(
          `El plugin «${manifest.name}» falló al iniciarse: ${errorMessage(error)}`
        );
      }
      if (!instance || typeof instance !== "object") {
        throw new Error(
          `El plugin «${manifest.name}» no devolvió una instancia válida desde createPlugin().`
        );
      }
      if (typeof instance.destroy !== "function") {
        console.warn(
          `El plugin «${manifest.name}» no implementa destroy(); se usará una limpieza vacía.`
        );
        try {
          instance.destroy = () => {
          };
        } catch {
        }
      }
      return instance;
    }
    /**
     * Precarga especulativa: deja el CSS inyectado y el módulo ES compilado en
     * memoria, sin crear contenedor ni llamar a createPlugin(). Nunca lanza.
     */
    async preload(info) {
      try {
        await Promise.all([this.ensureStyles(info), this.loadFactory(info)]);
      } catch {
      }
    }
    /** Invalida época, fábricas y estilos en memoria de un plugin (o de todos). */
    invalidate(pluginId) {
      invalidatePluginCache(pluginId);
      if (pluginId) {
        this.forgetPlugin(pluginId);
        return;
      }
      this.factories.clear();
      this.factoryPromises.clear();
      this.styleSignatures.clear();
      this.stylePromises.clear();
    }
    forgetPlugin(pluginId) {
      const prefix = `${pluginId}@`;
      for (const key of Array.from(this.factories.keys())) {
        if (key.startsWith(prefix)) {
          this.factories.delete(key);
        }
      }
      for (const key of Array.from(this.factoryPromises.keys())) {
        if (key.startsWith(prefix)) {
          this.factoryPromises.delete(key);
        }
      }
      this.styleSignatures.delete(pluginId);
      this.stylePromises.delete(pluginId);
    }
    loadFactory(info) {
      const { id, version } = info.manifest;
      const epoch = epochFor(id);
      const cacheKey = `${id}@${version}@${epoch}`;
      const cached = this.factories.get(cacheKey);
      if (cached) {
        return Promise.resolve(cached);
      }
      const pending = this.factoryPromises.get(cacheKey);
      if (pending) {
        return pending;
      }
      const task = this.importFactory(info, cacheKey, epoch);
      this.factoryPromises.set(cacheKey, task);
      const cleanup = () => {
        if (this.factoryPromises.get(cacheKey) === task) {
          this.factoryPromises.delete(cacheKey);
        }
      };
      task.then(cleanup, cleanup);
      return task;
    }
    async importFactory(info, cacheKey, epoch) {
      const { id, name, version, entry } = info.manifest;
      const entryUrl = pluginAssetUrl(id, entry);
      const url = `${entryUrl}?v=${encodeURIComponent(version)}&t=${epoch}`;
      let module;
      try {
        module = await import(
          /* @vite-ignore */
          url
        );
      } catch (error) {
        throw new Error(
          `No se pudo cargar el módulo del plugin «${name}» (${entry}): ${errorMessage(error)}`
        );
      }
      const factory = module.createPlugin ?? module.default;
      if (typeof factory !== "function") {
        throw new Error(
          `El plugin «${name}» no exporta createPlugin ni una exportación por defecto válida.`
        );
      }
      if (epochFor(id) === epoch) {
        this.factories.set(cacheKey, factory);
      }
      return factory;
    }
    async ensureStyles(info) {
      const { id, version, styles } = info.manifest;
      if (styles.length === 0) {
        this.removeStyleLinks(id);
        this.styleSignatures.delete(id);
        return;
      }
      const epoch = epochFor(id);
      const hrefs = styles.map(
        (style) => `${pluginAssetUrl(id, style)}?v=${encodeURIComponent(version)}&t=${epoch}`
      );
      const signature = hrefs.join("|");
      if (this.styleSignatures.get(id) === signature) {
        return;
      }
      const pending = this.stylePromises.get(id);
      if (pending) {
        await pending;
        if (this.styleSignatures.get(id) === signature) {
          return;
        }
      }
      const task = this.injectStyles(id, hrefs, signature);
      this.stylePromises.set(id, task);
      try {
        await task;
      } finally {
        if (this.stylePromises.get(id) === task) {
          this.stylePromises.delete(id);
        }
      }
    }
    async injectStyles(pluginId, hrefs, signature) {
      this.removeStyleLinks(pluginId);
      const pending = [];
      for (const href of hrefs) {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = href;
        link.dataset.uvPlugin = pluginId;
        pending.push(
          new Promise((resolve) => {
            link.addEventListener("load", () => resolve(), { once: true });
            link.addEventListener(
              "error",
              () => {
                console.warn(`No se pudo cargar la hoja de estilos del plugin «${pluginId}»: ${href}`);
                resolve();
              },
              { once: true }
            );
          })
        );
        document.head.appendChild(link);
      }
      await Promise.all(pending);
      this.styleSignatures.set(pluginId, signature);
    }
    removeStyleLinks(pluginId) {
      document.querySelectorAll("link[data-uv-plugin]").forEach((link) => {
        if (link.dataset.uvPlugin === pluginId) {
          link.remove();
        }
      });
    }
  };

  // src/host-sdk.ts
  var HostContext = class {
    constructor(options) {
      this.apiVersion = "1.0";
      this.options = options;
      this.pluginId = options.plugin.manifest.id;
      this.assetBaseUrl = pluginAssetUrl(this.pluginId, "");
    }
    get filePath() {
      return this.options.getFilePath();
    }
    get fileName() {
      return this.options.getFileName();
    }
    get theme() {
      return this.options.getTheme();
    }
    readFile(path) {
      return this.options.readFile(path ?? this.filePath);
    }
    listSiblingFiles(extensions) {
      return this.options.listSiblingFiles(extensions);
    }
    copyImage(pngBytes, options) {
      return this.options.copyImage(pngBytes, options);
    }
    async saveFile(bytes, targetPath) {
      const destination = targetPath ?? this.filePath;
      await this.options.saveFile(bytes, destination);
      return destination;
    }
    pickFile(filters) {
      return this.options.pickFile(filters);
    }
    pickSavePath(defaultName, filters) {
      return this.options.pickSavePath(defaultName ?? this.fileName, filters);
    }
    setDirty(dirty) {
      this.options.setDirty(dirty);
    }
    setStatus(items) {
      this.options.setStatus(items);
    }
    notify(message, level = "info") {
      this.options.notify(message, level);
    }
    invokeBackend(method, params) {
      return this.options.invokeBackend(method, params);
    }
  };

  // src/toast.ts
  var TOAST_LIFETIME = 3500;
  var MAX_TOASTS = 4;
  var LEVEL_ICONS = {
    info: icons.info,
    success: icons.success,
    warning: icons.warning,
    error: icons.error
  };
  function toastContainer() {
    return document.getElementById("uv-toasts");
  }
  function removeToast(element) {
    if (!element.isConnected || element.classList.contains("uv-toast-out")) {
      return;
    }
    element.classList.add("uv-toast-out");
    window.setTimeout(() => element.remove(), 190);
  }
  function notify(message, level = "info") {
    const container = toastContainer();
    if (!container) {
      console.warn(`[${level}] ${message}`);
      return;
    }
    while (container.children.length >= MAX_TOASTS) {
      container.firstElementChild?.remove();
    }
    const safeLevel = level in LEVEL_ICONS ? level : "info";
    const element = document.createElement("div");
    element.className = `uv-toast uv-toast-${safeLevel}`;
    element.setAttribute("role", safeLevel === "error" ? "alert" : "status");
    const icon = document.createElement("span");
    icon.className = "uv-toast-icon";
    icon.innerHTML = LEVEL_ICONS[safeLevel];
    const text = document.createElement("div");
    text.className = "uv-toast-text";
    text.textContent = message;
    const close = document.createElement("button");
    close.type = "button";
    close.className = "uv-toast-close";
    close.title = "Cerrar notificación";
    close.setAttribute("aria-label", "Cerrar notificación");
    close.innerHTML = icons.close;
    element.append(icon, text, close);
    container.appendChild(element);
    let remaining = TOAST_LIFETIME;
    let startedAt = Date.now();
    let timer = window.setTimeout(() => removeToast(element), remaining);
    const pause = () => {
      window.clearTimeout(timer);
      remaining = Math.max(0, remaining - (Date.now() - startedAt));
      element.classList.add("uv-toast-paused");
    };
    const resume = () => {
      startedAt = Date.now();
      element.classList.remove("uv-toast-paused");
      timer = window.setTimeout(() => removeToast(element), remaining);
    };
    element.addEventListener("mouseenter", pause);
    element.addEventListener("mouseleave", resume);
    close.addEventListener("click", () => {
      window.clearTimeout(timer);
      removeToast(element);
    });
  }

  // src/dialogs.ts
  var dialogSequence = 0;
  function modalRoot() {
    return document.getElementById("uv-modal-root");
  }
  function iconFor(kind) {
    switch (kind) {
      case "danger":
        return icons.error;
      case "warning":
        return icons.warning;
      case "success":
        return icons.success;
      default:
        return icons.info;
    }
  }
  function dismiss(overlay) {
    if (!overlay.isConnected) {
      return;
    }
    overlay.classList.add("uv-modal-closing");
    window.setTimeout(() => overlay.remove(), 150);
  }
  function attachFocusTrap(overlay, signal) {
    overlay.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Tab") {
          return;
        }
        const focusables = Array.from(
          overlay.querySelectorAll(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((element) => element.offsetParent !== null);
        if (focusables.length === 0) {
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!first || !last) {
          return;
        }
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      },
      { signal }
    );
  }
  function showConfirm(options) {
    return new Promise((resolve) => {
      const root = modalRoot();
      if (!root) {
        resolve(window.confirm(`${options.title}

${options.message}`));
        return;
      }
      const iconKind = options.icon ?? (options.danger ? "danger" : "info");
      const iconMarkup = iconFor(iconKind);
      const titleId = `uv-dialog-title-${++dialogSequence}`;
      const confirmLabel = options.confirmLabel ?? "Aceptar";
      const cancelLabel = options.cancelLabel ?? "Cancelar";
      const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const overlay = document.createElement("div");
      overlay.className = "uv-modal-backdrop uv-modal-backdrop-dialog";
      overlay.innerHTML = `
      <div class="uv-dialog uv-dialog-${iconKind}" role="alertdialog" aria-modal="true" aria-labelledby="${titleId}">
        <div class="uv-dialog-icon uv-dialog-icon-${iconKind}">${iconMarkup}</div>
        <div class="uv-dialog-content">
          <h2 class="uv-dialog-title" id="${titleId}">${escapeHtml(options.title)}</h2>
          <p class="uv-dialog-message">${escapeHtml(options.message)}</p>
          ${options.detail ? `<p class="uv-dialog-detail">${escapeHtml(options.detail)}</p>` : ""}
        </div>
        <div class="uv-dialog-actions">
          <button type="button" class="uv-btn" data-action="cancel">${escapeHtml(cancelLabel)}</button>
          <button type="button" class="uv-btn ${options.danger ? "uv-btn-danger" : "uv-btn-primary"}" data-action="confirm">${escapeHtml(confirmLabel)}</button>
        </div>
      </div>`;
      root.appendChild(overlay);
      const controller = new AbortController();
      let settled = false;
      const finish = (value) => {
        if (settled) {
          return;
        }
        settled = true;
        controller.abort();
        dismiss(overlay);
        window.setTimeout(() => previouslyFocused?.focus?.(), 160);
        resolve(value);
      };
      document.addEventListener(
        "keydown",
        (event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            finish(false);
          }
        },
        { capture: true, signal: controller.signal }
      );
      overlay.addEventListener(
        "click",
        (event) => {
          if (event.target === overlay) {
            finish(false);
          }
        },
        { signal: controller.signal }
      );
      overlay.querySelector('[data-action="cancel"]')?.addEventListener("click", () => finish(false), { signal: controller.signal });
      overlay.querySelector('[data-action="confirm"]')?.addEventListener("click", () => finish(true), { signal: controller.signal });
      attachFocusTrap(overlay, controller.signal);
      const focusTarget = options.danger ? overlay.querySelector('[data-action="cancel"]') : overlay.querySelector('[data-action="confirm"]');
      window.setTimeout(() => focusTarget?.focus(), 30);
    });
  }
  function showSaveDiscardCancel(fileName) {
    return new Promise((resolve) => {
      const root = modalRoot();
      if (!root) {
        const save = window.confirm(
          `«${fileName}» tiene cambios sin guardar.

Aceptar = Guardar · Cancelar = Descartar`
        );
        resolve(save ? "save" : "discard");
        return;
      }
      const titleId = `uv-dialog-title-${++dialogSequence}`;
      const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const overlay = document.createElement("div");
      overlay.className = "uv-modal-backdrop uv-modal-backdrop-dialog";
      overlay.innerHTML = `
      <div class="uv-dialog uv-dialog-warning" role="alertdialog" aria-modal="true" aria-labelledby="${titleId}">
        <div class="uv-dialog-icon uv-dialog-icon-warning">${icons.warning}</div>
        <div class="uv-dialog-content">
          <h2 class="uv-dialog-title" id="${titleId}">¿Guardar cambios antes de cerrar?</h2>
          <p class="uv-dialog-message">El documento «<strong>${escapeHtml(fileName)}</strong>» tiene cambios sin guardar.</p>
          <p class="uv-dialog-detail">Si descartas los cambios, se perderán permanentemente.</p>
        </div>
        <div class="uv-dialog-actions">
          <button type="button" class="uv-btn" data-action="cancel">Cancelar</button>
          <button type="button" class="uv-btn uv-btn-danger-ghost" data-action="discard">Descartar cambios</button>
          <button type="button" class="uv-btn uv-btn-primary" data-action="save">Guardar</button>
        </div>
      </div>`;
      root.appendChild(overlay);
      const controller = new AbortController();
      let settled = false;
      const finish = (value) => {
        if (settled) {
          return;
        }
        settled = true;
        controller.abort();
        dismiss(overlay);
        window.setTimeout(() => previouslyFocused?.focus?.(), 160);
        resolve(value);
      };
      document.addEventListener(
        "keydown",
        (event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            finish("cancel");
          }
        },
        { capture: true, signal: controller.signal }
      );
      overlay.addEventListener(
        "click",
        (event) => {
          if (event.target === overlay) {
            finish("cancel");
          }
        },
        { signal: controller.signal }
      );
      overlay.querySelector('[data-action="cancel"]')?.addEventListener("click", () => finish("cancel"), { signal: controller.signal });
      overlay.querySelector('[data-action="discard"]')?.addEventListener("click", () => finish("discard"), { signal: controller.signal });
      overlay.querySelector('[data-action="save"]')?.addEventListener("click", () => finish("save"), { signal: controller.signal });
      attachFocusTrap(overlay, controller.signal);
      window.setTimeout(
        () => overlay.querySelector('[data-action="save"]')?.focus(),
        30
      );
    });
  }
  function showExitDialog(files) {
    return new Promise((resolve) => {
      const root = modalRoot();
      if (!root) {
        const save = window.confirm(
          files.length === 1 ? `«${files[0]?.fileName ?? ""}» tiene cambios sin guardar.

Aceptar = Guardar y salir` : `Hay ${files.length} documentos con cambios sin guardar.

Aceptar = Guardar todos y salir`
        );
        if (save) {
          resolve("save");
          return;
        }
        const discard = window.confirm(
          "Si no guardas, los cambios se perderán permanentemente.\n\n¿Descartar y salir?"
        );
        resolve(discard ? "discard" : "cancel");
        return;
      }
      const first = files[0];
      if (!first) {
        resolve("cancel");
        return;
      }
      const multi = files.length > 1;
      const titleId = `uv-dialog-title-${++dialogSequence}`;
      const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const title = multi ? `Hay ${files.length} documentos con cambios sin guardar` : "¿Guardar los cambios antes de salir?";
      const message = multi ? "Estos documentos tienen cambios que aún no se han guardado:" : `El documento «<strong>${escapeHtml(first.fileName)}</strong>» tiene cambios sin guardar.`;
      const list = multi ? `<ul class="uv-exit-list" aria-label="Documentos con cambios sin guardar">${files.map((file) => {
        const extension = extensionOf(file.filePath);
        return `<li class="uv-exit-file" title="${escapeAttr(file.filePath)}">
              <span class="uv-exit-file-icon ${fileKindClass(extension)}">${fileIconSvg(extension)}</span>
              <span class="uv-exit-file-name">${escapeHtml(file.fileName)}</span>
            </li>`;
      }).join("")}</ul>` : "";
      const saveLabel = multi ? "Guardar todos y salir" : "Guardar y salir";
      const discardLabel = multi ? "Descartar todos y salir" : "Descartar y salir";
      const overlay = document.createElement("div");
      overlay.className = "uv-modal-backdrop uv-modal-backdrop-dialog";
      overlay.innerHTML = `
      <div class="uv-dialog uv-dialog-warning uv-exit-dialog" role="alertdialog" aria-modal="true" aria-labelledby="${titleId}">
        <div class="uv-dialog-icon uv-dialog-icon-warning">${icons.warning}</div>
        <div class="uv-dialog-content">
          <h2 class="uv-dialog-title" id="${titleId}">${escapeHtml(title)}</h2>
          <p class="uv-dialog-message">${message}</p>
          ${list}
          <p class="uv-dialog-detail">Si descartas los cambios, se perderán permanentemente.</p>
        </div>
        <div class="uv-dialog-actions">
          <button type="button" class="uv-btn" data-action="cancel">Cancelar</button>
          <button type="button" class="uv-btn uv-btn-danger-ghost" data-action="discard">${discardLabel}</button>
          <button type="button" class="uv-btn uv-btn-primary" data-action="save">${saveLabel}</button>
        </div>
      </div>`;
      root.appendChild(overlay);
      const controller = new AbortController();
      let settled = false;
      const finish = (value) => {
        if (settled) {
          return;
        }
        settled = true;
        controller.abort();
        dismiss(overlay);
        window.setTimeout(() => previouslyFocused?.focus?.(), 160);
        resolve(value);
      };
      document.addEventListener(
        "keydown",
        (event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            finish("cancel");
          }
        },
        { capture: true, signal: controller.signal }
      );
      overlay.addEventListener(
        "click",
        (event) => {
          if (event.target === overlay) {
            finish("cancel");
          }
        },
        { signal: controller.signal }
      );
      overlay.querySelector('[data-action="cancel"]')?.addEventListener("click", () => finish("cancel"), { signal: controller.signal });
      overlay.querySelector('[data-action="discard"]')?.addEventListener("click", () => finish("discard"), { signal: controller.signal });
      overlay.querySelector('[data-action="save"]')?.addEventListener("click", () => finish("save"), { signal: controller.signal });
      attachFocusTrap(overlay, controller.signal);
      window.setTimeout(
        () => overlay.querySelector('[data-action="save"]')?.focus(),
        30
      );
    });
  }

  // src/welcome.ts
  function renderRecent(recent) {
    if (recent.length === 0) {
      return "";
    }
    const items = recent.map((path) => {
      const extension = extensionOf(path);
      return `
        <button type="button" class="uv-recent-item" data-recent="${escapeAttr(path)}" title="${escapeAttr(path)}">
          <span class="uv-file-tile ${fileKindClass(extension)}">${fileIconSvg(extension)}</span>
          <span class="uv-recent-info">
            <span class="uv-recent-name">${escapeHtml(baseName(path))}</span>
            <span class="uv-recent-path">${escapeHtml(dirName(path) || path)}</span>
          </span>
          <span class="uv-recent-arrow">${icons.arrowRight}</span>
        </button>`;
    }).join("");
    return `
    <section class="uv-recent" aria-label="Archivos recientes">
      <div class="uv-recent-header">
        <h2 class="uv-recent-title">Archivos recientes</h2>
        <button type="button" class="uv-link-btn" data-action="clear-recent">Limpiar lista</button>
      </div>
      <div class="uv-recent-list">${items}</div>
    </section>`;
  }
  function renderWelcome(root, plugins, recent, actions) {
    const enabledPlugins = plugins.filter((plugin) => plugin.enabled);
    const extensions = Array.from(
      new Set(enabledPlugins.flatMap((plugin) => plugin.manifest.extensions))
    ).sort((a, b) => a.localeCompare(b, "es"));
    const formatsText = extensions.length ? humanList(extensions.map((extension) => `.${extension}`)) : "";
    const subtitle = formatsText ? `Abre y edita documentos ${formatsText} con plugins instalables, 100% offline.` : "Instala tu primer plugin para empezar a abrir documentos, 100% offline.";
    const formatChips = extensions.length ? `<span class="uv-formats-label">Formatos compatibles</span>${extensions.map((extension) => `<span class="uv-format-chip">.${escapeHtml(extension)}</span>`).join("")}` : '<span class="uv-formats-empty">Aún no hay formatos compatibles</span>';
    const pluginSummary = enabledPlugins.length ? `${enabledPlugins.length} ${plural(enabledPlugins.length, "plugin activo", "plugins activos")} · ${extensions.length} ${plural(extensions.length, "formato", "formatos")}` : "Ningún plugin activo";
    root.innerHTML = `
    <div class="uv-welcome-inner">
      <div class="uv-logo" aria-hidden="true">${icons.appMark}</div>
      <h1 class="uv-welcome-title">Visor Universal</h1>
      <p class="uv-welcome-subtitle">${escapeHtml(subtitle)}</p>

      <div class="uv-formats">${formatChips}</div>
      <div class="uv-plugin-summary">${escapeHtml(pluginSummary)}</div>

      <div class="uv-welcome-actions">
        <button type="button" class="uv-btn uv-btn-primary uv-btn-lg" data-action="open">
          ${icons.open}
          <span>Abrir documento…</span>
          <kbd class="uv-kbd">Ctrl+O</kbd>
        </button>
        <button type="button" class="uv-btn uv-btn-lg" data-action="new" aria-haspopup="menu" aria-controls="uv-newdoc-menu" aria-expanded="false">
          ${icons.plus}
          <span>Nuevo documento…</span>
          <kbd class="uv-kbd">Ctrl+N</kbd>
        </button>
        <button type="button" class="uv-btn uv-btn-lg" data-action="plugins">
          ${icons.plugins}
          <span>Gestionar plugins…</span>
        </button>
      </div>

      <button type="button" class="uv-dropzone" data-action="dropzone">
        <span class="uv-dropzone-icon">${icons.package}</span>
        <span class="uv-dropzone-title">Arrastra aquí un documento o un paquete <code>.uvplugin</code></span>
        <span class="uv-dropzone-hint">También puedes hacer clic para buscar un archivo</span>
      </button>

      ${renderRecent(recent)}

      <p class="uv-welcome-footnote">Todo se procesa localmente en tu equipo. Sin conexión y sin conversiones.</p>
    </div>`;
    root.querySelector('[data-action="open"]')?.addEventListener("click", () => {
      actions.openDocument();
    });
    root.querySelector('[data-action="dropzone"]')?.addEventListener("click", () => {
      actions.openDocument();
    });
    root.querySelector('[data-action="new"]')?.addEventListener("click", (event) => {
      const anchor = event.currentTarget;
      if (anchor) {
        actions.createDocument(anchor);
      }
    });
    root.querySelectorAll('[data-action="plugins"]').forEach((element) => {
      element.addEventListener("click", () => actions.openPlugins());
    });
    root.querySelector('[data-action="clear-recent"]')?.addEventListener("click", () => actions.clearRecent());
    root.querySelectorAll("[data-recent]").forEach((element) => {
      element.addEventListener("click", () => {
        const path = element.dataset.recent;
        if (path) {
          actions.openRecent(path);
        }
      });
    });
  }

  // src/plugin-manager-ui.ts
  var CAPABILITY_LABELS = {
    read: "lectura",
    write: "edición",
    search: "búsqueda",
    print: "impresión",
    export: "exportación",
    backend: "motor nativo"
  };
  function capabilityLabel(capability) {
    return CAPABILITY_LABELS[capability.toLowerCase()] ?? capability;
  }
  var PluginManagerUI = class {
    constructor(root, host) {
      this.overlay = null;
      this.previouslyFocused = null;
      this.pending = /* @__PURE__ */ new Set();
      this.confirming = /* @__PURE__ */ new Set();
      this.busy = false;
      this.handleKeyDown = (event) => {
        if (event.key !== "Escape" || !this.overlay) {
          return;
        }
        const overlays = document.querySelectorAll(".uv-modal-backdrop");
        if (overlays.length > 0 && overlays[overlays.length - 1] !== this.overlay) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        this.close();
      };
      this.handleClick = (event) => {
        const target = event.target.closest("[data-action]");
        if (!target) {
          return;
        }
        const action = target.dataset.action;
        if (action === "close") {
          this.close();
          return;
        }
        if (action === "install-package") {
          void this.runInstall("package");
          return;
        }
        if (action === "install-folder") {
          void this.runInstall("folder");
          return;
        }
        const card = target.closest("[data-plugin-id]");
        const pluginId = card?.dataset.pluginId;
        if (!pluginId) {
          return;
        }
        const plugin = this.host.listPlugins().find((item) => item.manifest.id === pluginId);
        if (!plugin) {
          return;
        }
        if (action === "uninstall") {
          this.confirming.add(pluginId);
          this.render();
        } else if (action === "cancel-uninstall") {
          this.confirming.delete(pluginId);
          this.render();
        } else if (action === "confirm-uninstall") {
          void this.runUninstall(plugin);
        }
      };
      this.handleChange = (event) => {
        const input = event.target;
        if (!input.matches('input[data-action="toggle"]')) {
          return;
        }
        const card = input.closest("[data-plugin-id]");
        const pluginId = card?.dataset.pluginId;
        if (!pluginId) {
          return;
        }
        const plugin = this.host.listPlugins().find((item) => item.manifest.id === pluginId);
        if (!plugin) {
          return;
        }
        const enabled = input.checked;
        this.pending.add(pluginId);
        input.disabled = true;
        void (async () => {
          try {
            await this.host.setEnabled(plugin, enabled);
          } catch {
          } finally {
            this.pending.delete(pluginId);
            this.render();
          }
        })();
      };
      this.root = root;
      this.host = host;
      document.addEventListener("keydown", this.handleKeyDown, true);
    }
    isOpen() {
      return this.overlay !== null;
    }
    toggle() {
      if (this.isOpen()) {
        this.close();
      } else {
        this.open();
      }
    }
    open() {
      if (this.overlay) {
        return;
      }
      this.previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const overlay = document.createElement("div");
      overlay.className = "uv-modal-backdrop uv-plugin-manager-backdrop";
      overlay.innerHTML = `
      <div class="uv-modal uv-plugin-manager" role="dialog" aria-modal="true" aria-labelledby="uv-pm-title">
        <header class="uv-modal-header">
          <div class="uv-modal-heading">
            <div class="uv-modal-icon">${icons.plugins}</div>
            <div class="uv-modal-heading-text">
              <h2 class="uv-modal-title" id="uv-pm-title">Gestión de plugins</h2>
              <p class="uv-modal-subtitle">Instala, activa o desinstala extensiones sin reiniciar Visor Universal.</p>
            </div>
          </div>
          <button type="button" class="uv-modal-close" data-action="close" title="Cerrar (Esc)" aria-label="Cerrar gestor de plugins">${icons.close}</button>
        </header>

        <div class="uv-pm-toolbar">
          <button type="button" class="uv-btn uv-btn-primary" data-action="install-package">
            ${icons.package}<span>Instalar paquete .uvplugin…</span>
          </button>
          <button type="button" class="uv-btn" data-action="install-folder">
            ${icons.folder}<span>Instalar desde carpeta…</span>
          </button>
          <span class="uv-pm-count" data-ref="count"></span>
        </div>

        <div class="uv-pm-list" data-ref="list" role="list"></div>

        <footer class="uv-modal-footer">
          <span>Los cambios se aplican al instante, también en las pestañas abiertas.</span>
          <span class="uv-modal-footer-hint"><kbd class="uv-kbd">Esc</kbd> para cerrar</span>
        </footer>
      </div>`;
      this.root.appendChild(overlay);
      this.overlay = overlay;
      overlay.addEventListener("click", (event) => {
        if (event.target === overlay) {
          this.close();
        }
      });
      overlay.addEventListener("click", this.handleClick);
      overlay.addEventListener("change", this.handleChange);
      overlay.addEventListener("keydown", (event) => {
        if (event.key !== "Tab") {
          return;
        }
        const focusables = Array.from(
          overlay.querySelectorAll(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((element) => element.offsetParent !== null);
        if (focusables.length === 0) {
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!first || !last) {
          return;
        }
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      });
      this.render();
      window.setTimeout(() => {
        this.overlay?.querySelector('[data-action="close"]')?.focus();
      }, 30);
    }
    close() {
      if (!this.overlay) {
        return;
      }
      this.overlay.remove();
      this.overlay = null;
      this.pending.clear();
      this.confirming.clear();
      window.setTimeout(() => this.previouslyFocused?.focus?.(), 30);
    }
    /** Vuelve a pintar la lista si el gestor está abierto. */
    refresh() {
      this.render();
    }
    render() {
      if (!this.overlay) {
        return;
      }
      const plugins = this.host.listPlugins();
      const enabledCount = plugins.filter((plugin) => plugin.enabled).length;
      const count = this.overlay.querySelector('[data-ref="count"]');
      if (count) {
        count.textContent = `${plugins.length} ${plural(plugins.length, "plugin instalado", "plugins instalados")} · ${enabledCount} ${plural(enabledCount, "activo", "activos")}`;
      }
      const list = this.overlay.querySelector('[data-ref="list"]');
      if (!list) {
        return;
      }
      const packageButton = this.overlay.querySelector(
        '[data-action="install-package"]'
      );
      const folderButton = this.overlay.querySelector(
        '[data-action="install-folder"]'
      );
      if (packageButton) {
        packageButton.disabled = this.busy;
      }
      if (folderButton) {
        folderButton.disabled = this.busy;
      }
      const scrollTop = list.scrollTop;
      if (plugins.length === 0) {
        list.innerHTML = `
        <div class="uv-pm-empty">
          <div class="uv-pm-empty-icon">${icons.plugins}</div>
          <h3>No hay plugins instalados</h3>
          <p>Instala un paquete <code>.uvplugin</code> o una carpeta con <code>manifest.json</code> para empezar a abrir documentos.</p>
        </div>`;
        return;
      }
      list.innerHTML = plugins.map((plugin) => this.renderCard(plugin)).join("");
      list.scrollTop = scrollTop;
    }
    renderCard(plugin) {
      const manifest = plugin.manifest;
      const pending = this.pending.has(manifest.id) || this.busy;
      const confirming = this.confirming.has(manifest.id);
      const extensions = manifest.extensions.length ? manifest.extensions.map((extension) => `<span class="uv-chip">.${escapeHtml(extension)}</span>`).join("") : '<span class="uv-pm-noext">Sin extensiones declaradas</span>';
      const capabilities = manifest.capabilities.length ? `<span class="uv-pm-caps">${manifest.capabilities.map((cap) => escapeHtml(capabilityLabel(cap))).join(" · ")}</span>` : "";
      return `
      <article class="uv-pm-card${plugin.enabled ? "" : " uv-pm-card-disabled"}" data-plugin-id="${escapeAttr(manifest.id)}" role="listitem">
        <div class="uv-pm-avatar">${icons.plugins}</div>
        <div class="uv-pm-info">
          <div class="uv-pm-heading">
            <h3 class="uv-pm-name">${escapeHtml(manifest.name)}</h3>
            <span class="uv-pm-version">v${escapeHtml(manifest.version)}</span>
            <span class="uv-pill ${plugin.enabled ? "uv-pill-success" : "uv-pill-muted"}">${plugin.enabled ? "Activo" : "Desactivado"}</span>
            ${plugin.bundled ? '<span class="uv-pill uv-pill-neutral">Incluido</span>' : ""}
          </div>
          <p class="uv-pm-author">por ${escapeHtml(manifest.author || "Autor desconocido")}</p>
          <p class="uv-pm-desc">${escapeHtml(manifest.description || "Sin descripción.")}</p>
          <div class="uv-pm-meta">
            <div class="uv-pm-chips">${extensions}</div>
            ${capabilities}
          </div>
        </div>
        <div class="uv-pm-actions">
          <label class="uv-switch" title="${plugin.enabled ? "Desactivar plugin" : "Activar plugin"}">
            <input
              type="checkbox"
              data-action="toggle"
              ${plugin.enabled ? "checked" : ""}
              ${pending ? "disabled" : ""}
              aria-label="${plugin.enabled ? "Desactivar" : "Activar"} ${escapeAttr(manifest.name)}"
            >
            <span class="uv-switch-track"><span class="uv-switch-thumb"></span></span>
          </label>
          ${confirming ? `<div class="uv-pm-confirm">
                   <span class="uv-pm-confirm-text">¿Desinstalar «${escapeHtml(manifest.name)}»?</span>
                   <div class="uv-pm-confirm-actions">
                     <button type="button" class="uv-btn-sm uv-btn-danger" data-action="confirm-uninstall" ${pending ? "disabled" : ""}>Sí, desinstalar</button>
                     <button type="button" class="uv-btn-sm" data-action="cancel-uninstall">Cancelar</button>
                   </div>
                 </div>` : `<button type="button" class="uv-btn-sm uv-btn-danger-ghost" data-action="uninstall" ${pending ? "disabled" : ""}>
                   ${icons.trash}<span>Desinstalar</span>
                 </button>`}
        </div>
      </article>`;
    }
    async runInstall(kind) {
      if (this.busy) {
        return;
      }
      this.busy = true;
      this.render();
      try {
        if (kind === "package") {
          await this.host.installPackageDialog();
        } else {
          await this.host.installFolderDialog();
        }
      } finally {
        this.busy = false;
        this.render();
      }
    }
    async runUninstall(plugin) {
      const pluginId = plugin.manifest.id;
      this.pending.add(pluginId);
      this.confirming.delete(pluginId);
      this.render();
      try {
        await this.host.uninstall(plugin);
      } catch {
      } finally {
        this.pending.delete(pluginId);
        this.render();
      }
    }
  };

  // src/main.ts
  var NEW_DOCUMENT_KINDS = [
    {
      kind: "md",
      label: "Markdown",
      extension: "md",
      defaultName: "nuevo-documento.md",
      filterName: "Markdown",
      iconExtension: "md"
    },
    {
      kind: "docx",
      label: "Word",
      extension: "docx",
      defaultName: "nuevo-documento.docx",
      filterName: "Documento de Word",
      iconExtension: "docx"
    },
    {
      kind: "xlsx",
      label: "Excel",
      extension: "xlsx",
      defaultName: "nueva-hoja.xlsx",
      filterName: "Hoja de cálculo de Excel",
      iconExtension: "xlsx"
    },
    {
      kind: "txt",
      label: "Texto plano",
      extension: "txt",
      defaultName: "nueva-nota.txt",
      filterName: "Texto plano",
      iconExtension: "txt"
    },
    {
      kind: "json",
      label: "JSON",
      extension: "json",
      defaultName: "datos.json",
      filterName: "JSON",
      iconExtension: "json"
    },
    {
      kind: "html",
      label: "HTML",
      extension: "html",
      defaultName: "pagina.html",
      filterName: "Página HTML",
      iconExtension: "html"
    }
  ];
  var state = {
    tabs: [],
    activeTabId: null,
    plugins: [],
    theme: "system",
    effectiveTheme: "light",
    recent: [],
    lastTabs: []
  };
  var loader = new PluginLoader();
  var appEl;
  var titlebarEl;
  var tabsEl;
  var welcomeEl;
  var panesEl;
  var statusLeftEl;
  var statusCenterEl;
  var statusRightEl;
  var statusPluginEl;
  var openBtn;
  var saveBtn;
  var pluginsBtn;
  var pluginsBadgeEl;
  var themeToggleBtn;
  var themeIconEl;
  var newTabBtn;
  var tabsPrevBtn;
  var tabsNextBtn;
  var tabsMenuBtn;
  var tabsMenuEl;
  var newDocMenuEl;
  var bootScreenEl;
  var modalRootEl;
  var pluginManager = null;
  var systemQuery;
  var tabSequence = 0;
  var refreshSequence = 0;
  var persistTimer = null;
  var installInProgress = false;
  var domDragDepth = 0;
  var startupPending = true;
  var pendingOpenPaths = [];
  var resolveStartupDone = null;
  var startupDone = new Promise((resolve) => {
    resolveStartupDone = resolve;
  });
  var exitDialogOpen = false;
  var tabsMenuOpen = false;
  var newDocMenuOpen = false;
  var newDocMenuAnchor = null;
  var newDocMenuRendered = false;
  var tabsResizeObserver = null;
  var tabsScrollFrame = 0;
  var suppressTabClick = false;
  var suppressTabClickTimer = 0;
  var openInFlight = /* @__PURE__ */ new Set();
  var PREFETCH_TTL_MS = 15e3;
  var prefetchedBytes = /* @__PURE__ */ new Map();
  var prefetchExpiry = /* @__PURE__ */ new Map();
  var initialPrewarmDone = false;
  var idlePrewarmScheduled = false;
  var idlePrewarmGeneration = 0;
  var hoverPrewarmTimer = null;
  var hoverPrewarmTabId = null;
  var STORAGE_THEME = "uv_theme";
  var STORAGE_ACTIVE_TAB = "uv_active_tab";
  var STORAGE_TAB_COUNT = "uv_tab_count";
  var tabDrag = null;
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
  function boot() {
    cacheElements();
    hydrateIcons();
    systemQuery = window.matchMedia("(prefers-color-scheme: dark)");
    systemQuery.addEventListener("change", handleSystemThemeChange);
    applyTheme(readCachedTheme(), false);
    wireToolbar();
    wireTabBar();
    wireNewDocumentMenu();
    wireTabsNavigation();
    wireTabDragReorder();
    wireDomDragAndDrop();
    installKeyboardShortcuts();
    installBeforeUnload();
    window.addEventListener("resize", () => {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      requestAnimationFrame(() => {
        window.scrollTo(0, 0);
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
        updateTabsOverflow();
        if (tabsMenuOpen) {
          positionTabsMenu();
        }
        if (newDocMenuOpen) {
          positionNewDocumentMenu();
        }
      });
    });
    if ("ResizeObserver" in window) {
      tabsResizeObserver = new ResizeObserver(() => updateTabsOverflow());
      tabsResizeObserver.observe(tabsEl);
    }
    updateTabsOverflow();
    pluginManager = new PluginManagerUI(modalRootEl, {
      listPlugins: () => state.plugins,
      installPackageDialog,
      installFolderDialog,
      setEnabled: setPluginEnabled,
      uninstall: uninstallPlugin
    });
    renderWelcomeView();
    updatePluginBadge();
    updateWorkspaceVisibility();
    updateStatusbar();
    updateSaveButton();
    updateTitle();
    void bootstrap();
  }
  async function bootstrap() {
    try {
      await installOpenFilesListener();
      await installCloseRequestedListener();
      await loadAppState();
      await refreshPlugins({ silent: true });
      await installNativeDragAndDrop();
      await openStartupFiles();
    } catch (error) {
      console.warn("Error durante el arranque de la interfaz", error);
    } finally {
      finishStartup();
    }
    updateStatusbar();
    updateSaveButton();
    updateTitle();
    if (!hasTauri()) {
      notify(
        "La interfaz se está ejecutando fuera de Tauri. Algunas funciones de escritorio no estarán disponibles.",
        "warning"
      );
    }
  }
  function finishStartup() {
    startupPending = false;
    resolveStartupDone?.();
    resolveStartupDone = null;
    updateWorkspaceVisibility();
    if (!state.tabs.some((tab) => !tab.closed) && welcomeEl.childElementCount === 0) {
      renderWelcomeView();
    }
    updateTabsOverflow();
    if (bootScreenEl) {
      bootScreenEl.classList.add("uv-boot-screen-hidden");
      window.setTimeout(() => bootScreenEl.remove(), 260);
    }
    if (pendingOpenPaths.length > 0) {
      const paths = pendingOpenPaths.splice(0);
      void handleOpenFiles(paths);
    }
  }
  function cacheElements() {
    appEl = requireElement("uv-app");
    titlebarEl = requireElement("uv-titlebar");
    tabsEl = requireElement("uv-tabs");
    welcomeEl = requireElement("uv-welcome");
    panesEl = requireElement("uv-tab-panes");
    statusLeftEl = requireElement("status-left");
    statusCenterEl = requireElement("status-center");
    statusRightEl = requireElement("status-right");
    statusPluginEl = requireElement("status-plugin");
    openBtn = requireElement("uv-btn-open");
    saveBtn = requireElement("uv-btn-save");
    pluginsBtn = requireElement("uv-btn-plugins");
    pluginsBadgeEl = requireElement("uv-plugins-badge");
    themeToggleBtn = requireElement("uv-theme-toggle");
    themeIconEl = requireElement("uv-theme-icon");
    newTabBtn = requireElement("uv-btn-newtab");
    tabsPrevBtn = requireElement("uv-tabs-prev");
    tabsNextBtn = requireElement("uv-tabs-next");
    tabsMenuBtn = requireElement("uv-btn-tabs-menu");
    tabsMenuEl = requireElement("uv-tabs-menu");
    newDocMenuEl = requireElement("uv-newdoc-menu");
    bootScreenEl = requireElement("uv-boot-screen");
    modalRootEl = requireElement("uv-modal-root");
  }
  function requireElement(id) {
    const element = document.getElementById(id);
    if (!element) {
      throw new Error(`No se encontró el elemento #${id} en index.html`);
    }
    return element;
  }
  function hydrateIcons() {
    document.querySelectorAll("[data-icon]").forEach((element) => {
      const key = element.dataset.icon;
      if (key && icons[key]) {
        element.innerHTML = icons[key];
      }
    });
  }
  function wireToolbar() {
    openBtn.addEventListener("click", () => {
      void openFileDialog();
    });
    saveBtn.addEventListener("click", () => {
      void saveActive(false);
    });
    pluginsBtn.addEventListener("click", () => {
      pluginManager?.open();
    });
    newTabBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleNewDocumentMenu(newTabBtn);
    });
    themeToggleBtn.addEventListener("click", () => {
      const next = state.effectiveTheme === "dark" ? "light" : "dark";
      applyTheme(next, true);
      saveStateSoon();
    });
  }
  function wireTabBar() {
    tabsEl.addEventListener("pointerenter", onTabPointerEnter, true);
    tabsEl.addEventListener("pointerleave", onTabPointerLeave, true);
    tabsEl.addEventListener("click", (event) => {
      if (suppressTabClick) {
        suppressTabClick = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const target = event.target;
      const tabElement = target.closest(".uv-tab");
      if (!tabElement) {
        return;
      }
      const tabId = tabElement.dataset.tabId;
      if (!tabId) {
        return;
      }
      if (target.closest(".uv-tab-close")) {
        event.stopPropagation();
        void closeTab(tabId);
        return;
      }
      activateTab(tabId);
    });
    tabsEl.addEventListener("auxclick", (event) => {
      if (event.button !== 1) {
        return;
      }
      const tabElement = event.target.closest(".uv-tab");
      const tabId = tabElement?.dataset.tabId;
      if (tabId) {
        event.preventDefault();
        void closeTab(tabId);
      }
    });
    tabsEl.addEventListener("keydown", (event) => {
      const tabElement = event.target.closest(".uv-tab");
      const tabId = tabElement?.dataset.tabId;
      if (!tabId) {
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activateTab(tabId);
      } else if (event.key === "Delete") {
        event.preventDefault();
        void closeTab(tabId);
      }
    });
  }
  function wireTabsNavigation() {
    tabsEl.addEventListener("wheel", onTabsWheel, { passive: false });
    tabsEl.addEventListener("scroll", updateTabsOverflow, { passive: true });
    tabsPrevBtn.addEventListener("click", () => {
      tabsEl.scrollBy({ left: -220, behavior: "smooth" });
    });
    tabsNextBtn.addEventListener("click", () => {
      tabsEl.scrollBy({ left: 220, behavior: "smooth" });
    });
    tabsMenuBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleTabsMenu();
    });
    tabsMenuEl.addEventListener("click", onTabsMenuClick);
    tabsMenuEl.addEventListener("keydown", onTabsMenuKeyDown);
    document.addEventListener("pointerdown", onDocumentPointerDownForMenu, true);
    document.addEventListener("keydown", onDocumentKeyDownForMenu, true);
  }
  function onTabsWheel(event) {
    if (event.ctrlKey) {
      return;
    }
    if (tabsEl.scrollWidth <= tabsEl.clientWidth + 2) {
      return;
    }
    const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    if (delta === 0) {
      return;
    }
    event.preventDefault();
    if (tabsMenuOpen) {
      closeTabsMenu();
    }
    if (newDocMenuOpen) {
      closeNewDocumentMenu();
    }
    tabsEl.scrollLeft += delta;
    updateTabsOverflow();
  }
  function updateTabsOverflow() {
    const openTabs = state.tabs.filter((tab) => !tab.closed);
    const openCount = openTabs.length;
    const overflow = tabsEl.scrollWidth > tabsEl.clientWidth + 2;
    const maxScroll = Math.max(0, tabsEl.scrollWidth - tabsEl.clientWidth);
    tabsPrevBtn.hidden = !overflow;
    tabsNextBtn.hidden = !overflow;
    tabsPrevBtn.disabled = !overflow || tabsEl.scrollLeft <= 1;
    tabsNextBtn.disabled = !overflow || tabsEl.scrollLeft >= maxScroll - 1;
    tabsMenuBtn.hidden = openCount === 0;
    tabsMenuBtn.title = openCount === 1 ? "Todas las pestañas (1 documento)" : `Todas las pestañas (${openCount} documentos)`;
    tabsMenuBtn.setAttribute("aria-label", tabsMenuBtn.title);
    tabsMenuBtn.setAttribute("aria-expanded", String(tabsMenuOpen));
    if (openCount === 0 && tabsMenuOpen) {
      closeTabsMenu();
    }
  }
  function toggleTabsMenu() {
    if (tabsMenuOpen) {
      closeTabsMenu(true);
    } else {
      openTabsMenu();
    }
  }
  function openTabsMenu() {
    if (!state.tabs.some((tab) => !tab.closed)) {
      return;
    }
    if (newDocMenuOpen) {
      closeNewDocumentMenu();
    }
    tabsMenuOpen = true;
    tabsMenuEl.hidden = false;
    tabsMenuBtn.setAttribute("aria-expanded", "true");
    renderTabsMenu();
    requestAnimationFrame(() => {
      if (!tabsMenuOpen) {
        return;
      }
      positionTabsMenu();
      const activeRow = tabsMenuEl.querySelector(".uv-tabs-menu-row.active") ?? tabsMenuEl.querySelector(".uv-tabs-menu-row");
      activeRow?.focus();
    });
  }
  function closeTabsMenu(restoreFocus = false) {
    if (!tabsMenuOpen && tabsMenuEl.hidden) {
      return;
    }
    tabsMenuOpen = false;
    tabsMenuEl.hidden = true;
    tabsMenuEl.innerHTML = "";
    tabsMenuBtn.setAttribute("aria-expanded", "false");
    if (restoreFocus) {
      tabsMenuBtn.focus();
    }
  }
  function positionTabsMenu() {
    if (!tabsMenuOpen) {
      return;
    }
    const rect = tabsMenuBtn.getBoundingClientRect();
    const width = Math.min(380, window.innerWidth - 16);
    tabsMenuEl.style.width = `${width}px`;
    const menuHeight = Math.min(tabsMenuEl.offsetHeight || 0, window.innerHeight * 0.6);
    let left = rect.right - width;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    let top = rect.bottom + 6;
    if (top + menuHeight > window.innerHeight - 8) {
      top = Math.max(8, rect.top - menuHeight - 6);
    }
    tabsMenuEl.style.left = `${left}px`;
    tabsMenuEl.style.top = `${top}px`;
  }
  function renderTabsMenu() {
    const openTabs = state.tabs.filter((tab) => !tab.closed);
    const focusedTabId = document.activeElement instanceof HTMLElement ? document.activeElement.closest("[data-tab-id]")?.dataset.tabId : void 0;
    if (openTabs.length === 0) {
      tabsMenuEl.innerHTML = '<div class="uv-tabs-menu-empty">No hay documentos abiertos</div>';
      return;
    }
    const nameCounts = /* @__PURE__ */ new Map();
    for (const tab of openTabs) {
      const key = tab.fileName.toLocaleLowerCase("es");
      nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
    }
    const rows = openTabs.map((tab) => {
      const active = tab.id === state.activeTabId;
      const duplicateName = (nameCounts.get(tab.fileName.toLocaleLowerCase("es")) ?? 0) > 1;
      const folder = dirName(tab.filePath) || tab.filePath;
      return `<div class="uv-tabs-menu-row${active ? " active" : ""}" role="menuitem" data-tab-id="${escapeAttr(tab.id)}" tabindex="${active ? "0" : "-1"}" aria-current="${active ? "true" : "false"}" title="${escapeAttr(tab.filePath)}">
        <span class="uv-tabs-menu-icon ${fileKindClass(tab.extension)}">${fileIconSvg(tab.extension)}</span>
        <span class="uv-tabs-menu-info">
          <span class="uv-tabs-menu-name">
            <span class="uv-tabs-menu-name-text">${escapeHtml(tab.fileName)}</span>
            ${tab.dirty ? '<span class="uv-tabs-menu-dirty" title="Cambios sin guardar"></span>' : ""}
          </span>
          ${duplicateName ? `<span class="uv-tabs-menu-path">${escapeHtml(folder)}</span>` : ""}
        </span>
        ${active ? `<span class="uv-tabs-menu-current" title="Pestaña activa">${icons.check}</span>` : ""}
        <button type="button" class="uv-tabs-menu-close" data-close-tab="${escapeAttr(tab.id)}" title="Cerrar pestaña" aria-label="Cerrar ${escapeAttr(tab.fileName)}">${icons.close}</button>
      </div>`;
    }).join("");
    tabsMenuEl.innerHTML = `
    <div class="uv-tabs-menu-header">
      <span>Todas las pestañas</span>
      <span class="uv-tabs-menu-count">${openTabs.length}</span>
    </div>
    ${rows}`;
    if (focusedTabId) {
      tabsMenuEl.querySelector(`.uv-tabs-menu-row[data-tab-id="${focusedTabId}"]`)?.focus();
    }
    if (tabsMenuOpen) {
      positionTabsMenu();
    }
  }
  function refreshTabsMenuIfOpen() {
    if (tabsMenuOpen) {
      renderTabsMenu();
    }
  }
  function onTabsMenuClick(event) {
    const target = event.target;
    const closeButton = target.closest("[data-close-tab]");
    if (closeButton) {
      event.preventDefault();
      event.stopPropagation();
      const tabId2 = closeButton.dataset.closeTab;
      if (tabId2) {
        void closeTab(tabId2).then(() => {
          if (!tabsMenuOpen) {
            return;
          }
          if (state.tabs.some((tab) => !tab.closed)) {
            renderTabsMenu();
          } else {
            closeTabsMenu(true);
          }
        });
      }
      return;
    }
    const row = target.closest(".uv-tabs-menu-row");
    const tabId = row?.dataset.tabId;
    if (tabId) {
      closeTabsMenu();
      activateTab(tabId);
      centerTabInTabs(tabId);
    }
  }
  function onTabsMenuKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeTabsMenu(true);
      return;
    }
    const rows = Array.from(tabsMenuEl.querySelectorAll(".uv-tabs-menu-row"));
    const currentRow = event.target.closest(".uv-tabs-menu-row");
    if (!currentRow) {
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const index = rows.indexOf(currentRow);
      const nextIndex = event.key === "ArrowDown" ? (index + 1) % rows.length : (index - 1 + rows.length) % rows.length;
      rows[nextIndex]?.focus();
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      if (event.target.closest("[data-close-tab]")) {
        return;
      }
      event.preventDefault();
      const tabId = currentRow.dataset.tabId;
      if (tabId) {
        closeTabsMenu();
        activateTab(tabId);
        centerTabInTabs(tabId);
      }
      return;
    }
    if (event.key === "Delete") {
      const tabId = currentRow.dataset.tabId;
      if (tabId) {
        event.preventDefault();
        void closeTab(tabId).then(() => {
          if (!tabsMenuOpen) {
            return;
          }
          if (state.tabs.some((tab) => !tab.closed)) {
            renderTabsMenu();
          } else {
            closeTabsMenu(true);
          }
        });
      }
    }
  }
  function onDocumentPointerDownForMenu(event) {
    const target = event.target;
    if (!target) {
      return;
    }
    if (tabsMenuOpen && !tabsMenuEl.contains(target) && !tabsMenuBtn.contains(target)) {
      closeTabsMenu();
    }
    if (newDocMenuOpen && !newDocMenuEl.contains(target) && !(newDocMenuAnchor?.contains(target) ?? false)) {
      closeNewDocumentMenu();
    }
  }
  function onDocumentKeyDownForMenu(event) {
    if (event.key !== "Escape") {
      return;
    }
    if (tabsMenuOpen) {
      event.preventDefault();
      closeTabsMenu(true);
      return;
    }
    if (newDocMenuOpen) {
      event.preventDefault();
      closeNewDocumentMenu(true);
    }
  }
  function wireNewDocumentMenu() {
    newDocMenuEl.addEventListener("click", onNewDocMenuClick);
    newDocMenuEl.addEventListener("keydown", onNewDocMenuKeyDown);
  }
  function toggleNewDocumentMenu(anchor) {
    if (newDocMenuOpen && newDocMenuAnchor === anchor) {
      closeNewDocumentMenu(true);
    } else {
      openNewDocumentMenu(anchor);
    }
  }
  function openNewDocumentMenu(anchor) {
    ensureNewDocumentMenu();
    if (tabsMenuOpen) {
      closeTabsMenu();
    }
    newDocMenuOpen = true;
    newDocMenuAnchor = anchor;
    newDocMenuEl.hidden = false;
    anchor.setAttribute("aria-expanded", "true");
    positionNewDocumentMenu();
    requestAnimationFrame(() => {
      if (!newDocMenuOpen) {
        return;
      }
      positionNewDocumentMenu();
      newDocMenuEl.querySelector(".uv-newdoc-item")?.focus();
    });
  }
  function closeNewDocumentMenu(restoreFocus = false) {
    if (!newDocMenuOpen && newDocMenuEl.hidden) {
      return;
    }
    const anchor = newDocMenuAnchor;
    newDocMenuOpen = false;
    newDocMenuAnchor = null;
    newDocMenuEl.hidden = true;
    anchor?.setAttribute("aria-expanded", "false");
    if (restoreFocus) {
      anchor?.focus();
    }
  }
  function ensureNewDocumentMenu() {
    if (newDocMenuRendered) {
      return;
    }
    newDocMenuRendered = true;
    const items = NEW_DOCUMENT_KINDS.map(
      (spec) => `
      <button type="button" class="uv-newdoc-item" role="menuitem" data-kind="${spec.kind}" title="Crear ${escapeAttr(spec.defaultName)}">
        <span class="uv-newdoc-icon ${fileKindClass(spec.iconExtension)}">${fileIconSvg(spec.iconExtension)}</span>
        <span class="uv-newdoc-info">
          <span class="uv-newdoc-name">${escapeHtml(spec.label)}</span>
          <span class="uv-newdoc-detail">${escapeHtml(spec.defaultName)}</span>
        </span>
        <span class="uv-newdoc-ext">.${spec.extension}</span>
      </button>`
    ).join("");
    newDocMenuEl.innerHTML = `
    <button type="button" class="uv-newdoc-item uv-newdoc-item-open" role="menuitem" data-action="open" title="Abrir un documento existente">
      <span class="uv-newdoc-icon uv-newdoc-icon-open">${icons.open}</span>
      <span class="uv-newdoc-info">
        <span class="uv-newdoc-name">Abrir archivo existente…</span>
        <span class="uv-newdoc-detail">Elige un documento de tu equipo</span>
      </span>
      <kbd class="uv-kbd">Ctrl+O</kbd>
    </button>
    <div class="uv-newdoc-sep" role="separator"></div>
    <div class="uv-newdoc-label">Crear nuevo documento</div>
    ${items}
    <div class="uv-newdoc-foot">${icons.check}<span>Se abrirá en una pestaña nueva, listo para escribir.</span></div>`;
  }
  function positionNewDocumentMenu() {
    if (!newDocMenuOpen) {
      return;
    }
    const anchor = newDocMenuAnchor ?? newTabBtn;
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(340, window.innerWidth - 16);
    newDocMenuEl.style.width = `${width}px`;
    newDocMenuEl.style.maxHeight = "";
    const naturalHeight = newDocMenuEl.offsetHeight || 0;
    const margin = 8;
    const gap = 6;
    const topBoundary = titlebarEl.getBoundingClientRect().bottom + 4;
    const belowTop = Math.max(rect.bottom + gap, topBoundary);
    const spaceBelow = Math.max(0, window.innerHeight - margin - belowTop);
    const aboveBottom = rect.top - gap;
    const spaceAbove = Math.max(0, aboveBottom - topBoundary);
    let top;
    let available;
    if (naturalHeight <= spaceBelow || spaceBelow >= spaceAbove) {
      top = belowTop;
      available = spaceBelow;
    } else {
      available = spaceAbove;
      top = Math.max(topBoundary, aboveBottom - Math.min(naturalHeight, spaceAbove));
    }
    newDocMenuEl.style.maxHeight = `${Math.max(180, Math.min(naturalHeight, available))}px`;
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
    newDocMenuEl.style.left = `${left}px`;
    newDocMenuEl.style.top = `${Math.max(topBoundary, top)}px`;
  }
  function onNewDocMenuClick(event) {
    const target = event.target;
    const item = target.closest(".uv-newdoc-item");
    if (!item) {
      return;
    }
    event.preventDefault();
    closeNewDocumentMenu();
    if (item.dataset.action === "open") {
      void openFileDialog();
      return;
    }
    const kind = item.dataset.kind;
    if (kind) {
      void createNewDocument(kind);
    }
  }
  function onNewDocMenuKeyDown(event) {
    const items = Array.from(
      newDocMenuEl.querySelectorAll(".uv-newdoc-item")
    );
    if (items.length === 0) {
      return;
    }
    const current = event.target.closest(".uv-newdoc-item");
    const index = current ? items.indexOf(current) : -1;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (index === -1) {
        items[0]?.focus();
        return;
      }
      const nextIndex = event.key === "ArrowDown" ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
      items[nextIndex]?.focus();
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      items[event.key === "Home" ? 0 : items.length - 1]?.focus();
      return;
    }
    if (event.key === "Tab") {
      closeNewDocumentMenu(true);
    }
  }
  function createDocumentSpec(kind) {
    return NEW_DOCUMENT_KINDS.find((spec) => spec.kind === kind) ?? NEW_DOCUMENT_KINDS[0];
  }
  function ensureDocumentExtension(path, extension) {
    const suffix = `.${extension}`;
    return path.toLowerCase().endsWith(suffix) ? path : `${path}${suffix}`;
  }
  async function createNewDocument(kind) {
    const spec = createDocumentSpec(kind);
    try {
      const chosen = await invoke("save_file_dialog", {
        defaultName: spec.defaultName,
        filters: [
          { name: spec.filterName, extensions: [spec.extension] },
          { name: "Todos los archivos", extensions: ["*"] }
        ]
      });
      if (!chosen) {
        return;
      }
      const chosenPath = chosen.trim();
      if (!chosenPath) {
        return;
      }
      const path = ensureDocumentExtension(chosenPath, spec.extension);
      await invoke("create_new_document", { path, kind: spec.kind });
      await openFile(path);
      notify(`Documento «${baseName(path)}» creado.`, "success");
    } catch (error) {
      notify(`No se pudo crear el documento: ${errorMessage(error)}`, "error");
    }
  }
  function wireTabDragReorder() {
    tabsEl.addEventListener("pointerdown", onTabPointerDown);
    window.addEventListener("pointermove", onTabPointerMove, { passive: false });
    window.addEventListener("pointerup", onTabPointerUp);
    window.addEventListener("pointercancel", onTabPointerCancel);
    window.addEventListener("blur", () => {
      if (tabDrag?.started) {
        finishTabDrag(false);
      }
    });
  }
  function onTabPointerDown(event) {
    if (event.button !== 0 || tabDrag) {
      return;
    }
    const target = event.target;
    if (target.closest(".uv-tab-close") || target.closest("button")) {
      return;
    }
    const tabEl = target.closest(".uv-tab");
    const tabId = tabEl?.dataset.tabId;
    if (!tabEl || !tabId) {
      return;
    }
    if (state.tabs.filter((tab) => !tab.closed).length < 2) {
      return;
    }
    closeTabsMenu();
    tabDrag = {
      tabId,
      tabEl,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      pointerX: event.clientX,
      started: false,
      dropIndex: 0,
      rafId: 0,
      indicator: null
    };
  }
  function onTabPointerMove(event) {
    const drag = tabDrag;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    drag.pointerX = event.clientX;
    if (!drag.started) {
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy)) {
        return;
      }
      beginTabDrag(drag);
    }
    event.preventDefault();
    updateTabDropIndicator();
  }
  function beginTabDrag(drag) {
    drag.started = true;
    drag.tabEl.classList.add("uv-tab-dragging");
    drag.tabEl.setAttribute("aria-grabbed", "true");
    appEl.classList.add("uv-reordering");
    try {
      drag.tabEl.setPointerCapture(drag.pointerId);
    } catch {
    }
    const indicator = document.createElement("div");
    indicator.className = "uv-tab-drop-indicator";
    indicator.setAttribute("aria-hidden", "true");
    tabsEl.appendChild(indicator);
    drag.indicator = indicator;
    updateTabDropIndicator();
    drag.rafId = requestAnimationFrame(autoScrollTabDrag);
  }
  function updateTabDropIndicator() {
    const drag = tabDrag;
    if (!drag?.started || !drag.indicator) {
      return;
    }
    const otherTabs = Array.from(tabsEl.querySelectorAll(".uv-tab")).filter(
      (element) => element.dataset.tabId !== drag.tabId
    );
    let insertion = otherTabs.length;
    for (let index = 0; index < otherTabs.length; index += 1) {
      const rect = otherTabs[index]?.getBoundingClientRect();
      if (rect && drag.pointerX < rect.left + rect.width / 2) {
        insertion = index;
        break;
      }
    }
    drag.dropIndex = insertion;
    let lineX;
    if (otherTabs.length === 0) {
      lineX = tabsEl.getBoundingClientRect().left + 8;
    } else if (insertion === 0) {
      lineX = otherTabs[0].getBoundingClientRect().left;
    } else if (insertion === otherTabs.length) {
      lineX = otherTabs[otherTabs.length - 1].getBoundingClientRect().right;
    } else {
      lineX = otherTabs[insertion].getBoundingClientRect().left;
    }
    const tabsRect = tabsEl.getBoundingClientRect();
    drag.indicator.style.left = `${lineX - tabsRect.left + tabsEl.scrollLeft - 1}px`;
  }
  function autoScrollTabDrag() {
    const drag = tabDrag;
    if (!drag?.started) {
      return;
    }
    const rect = tabsEl.getBoundingClientRect();
    const edge = 36;
    let delta = 0;
    if (drag.pointerX < rect.left + edge) {
      delta = -Math.min(14, Math.max(2, Math.ceil((rect.left + edge - drag.pointerX) / 3)));
    } else if (drag.pointerX > rect.right - edge) {
      delta = Math.min(14, Math.max(2, Math.ceil((drag.pointerX - (rect.right - edge)) / 3)));
    }
    if (delta !== 0) {
      const before = tabsEl.scrollLeft;
      tabsEl.scrollLeft += delta;
      if (tabsEl.scrollLeft !== before) {
        updateTabDropIndicator();
        updateTabsOverflow();
      }
    }
    drag.rafId = requestAnimationFrame(autoScrollTabDrag);
  }
  function onTabPointerUp(event) {
    if (!tabDrag || event.pointerId !== tabDrag.pointerId) {
      return;
    }
    if (tabDrag.started) {
      event.preventDefault();
      finishTabDrag(true);
    } else {
      tabDrag = null;
    }
  }
  function onTabPointerCancel(event) {
    if (!tabDrag || event.pointerId !== tabDrag.pointerId) {
      return;
    }
    finishTabDrag(false);
  }
  function finishTabDrag(applyOrder) {
    const drag = tabDrag;
    if (!drag) {
      return;
    }
    if (drag.started) {
      cancelAnimationFrame(drag.rafId);
      drag.tabEl.classList.remove("uv-tab-dragging");
      drag.tabEl.removeAttribute("aria-grabbed");
      appEl.classList.remove("uv-reordering");
      drag.indicator?.remove();
      try {
        if (drag.tabEl.hasPointerCapture(drag.pointerId)) {
          drag.tabEl.releasePointerCapture(drag.pointerId);
        }
      } catch {
      }
      suppressTabClick = true;
      window.clearTimeout(suppressTabClickTimer);
      suppressTabClickTimer = window.setTimeout(() => {
        suppressTabClick = false;
      }, 300);
    }
    tabDrag = null;
    if (!applyOrder || !drag.started) {
      return;
    }
    const tab = state.tabs.find((item) => item.id === drag.tabId && !item.closed);
    if (!tab) {
      return;
    }
    const openTabs = state.tabs.filter((item) => !item.closed);
    const others = openTabs.filter((item) => item.id !== tab.id);
    const newOrder = [...others];
    newOrder.splice(Math.max(0, Math.min(drag.dropIndex, newOrder.length)), 0, tab);
    const changed = newOrder.some((item, index) => item.id !== openTabs[index]?.id);
    if (!changed) {
      return;
    }
    const closedTabs = state.tabs.filter((item) => item.closed);
    state.tabs.splice(0, state.tabs.length, ...newOrder, ...closedTabs);
    renderTabBar();
    saveStateSoon();
  }
  function installBeforeUnload() {
    window.addEventListener("beforeunload", (event) => {
      if (state.tabs.some((tab) => tab.dirty && !tab.closed)) {
        event.preventDefault();
        event.returnValue = "";
      }
    });
  }
  function readLocalStorage(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  function writeLocalStorage(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
    }
  }
  function removeLocalStorage(key) {
    try {
      localStorage.removeItem(key);
    } catch {
    }
  }
  function readCachedTheme() {
    const cached = readLocalStorage(STORAGE_THEME);
    if (cached === "light" || cached === "dark" || cached === "system") {
      return cached;
    }
    return "system";
  }
  function cacheSessionLocally() {
    const openTabs = state.tabs.filter((tab) => !tab.closed);
    writeLocalStorage(STORAGE_TAB_COUNT, String(openTabs.length));
    const active = activeTab();
    if (active) {
      writeLocalStorage(STORAGE_ACTIVE_TAB, active.filePath);
    } else {
      removeLocalStorage(STORAGE_ACTIVE_TAB);
    }
  }
  function handleSystemThemeChange() {
    if (state.theme === "system") {
      applyTheme("system", true);
    }
  }
  function applyTheme(mode, notifyPlugins = true) {
    state.theme = mode;
    const effective = mode === "system" ? systemQuery.matches ? "dark" : "light" : mode;
    const changed = effective !== state.effectiveTheme;
    state.effectiveTheme = effective;
    document.documentElement.dataset.theme = effective;
    document.documentElement.style.colorScheme = effective;
    writeLocalStorage(STORAGE_THEME, mode);
    const isDark = effective === "dark";
    themeIconEl.innerHTML = isDark ? icons.sun : icons.moon;
    const themeLabel = isDark ? "Cambiar a tema claro" : "Cambiar a tema oscuro";
    themeToggleBtn.title = themeLabel;
    themeToggleBtn.setAttribute("aria-label", themeLabel);
    themeToggleBtn.setAttribute("aria-pressed", String(isDark));
    if (hasTauri()) {
      void invoke("set_window_theme", { theme: effective }).catch(() => void 0);
    }
    if (changed && notifyPlugins) {
      for (const tab of state.tabs) {
        if (tab.mode !== "ready" || !tab.instance?.onThemeChange) {
          continue;
        }
        try {
          tab.instance.onThemeChange(effective);
        } catch (error) {
          console.warn("Un plugin lanzó un error en onThemeChange()", error);
        }
      }
    }
  }
  async function loadAppState() {
    try {
      const appState = normalizeAppState(await invoke("get_app_state"));
      state.theme = appState.theme;
      state.recent = appState.recentFiles.slice(0, 20);
      state.lastTabs = appState.lastTabs.slice(0, 20);
      applyTheme(state.theme, false);
      renderWelcomeView();
    } catch (error) {
      if (hasTauri()) {
        console.warn("No se pudo cargar el estado de la aplicación", error);
      }
    }
  }
  function saveStateSoon() {
    cacheSessionLocally();
    if (!hasTauri()) {
      return;
    }
    if (persistTimer !== null) {
      window.clearTimeout(persistTimer);
    }
    persistTimer = window.setTimeout(() => {
      persistTimer = null;
      void persistAppState();
    }, 500);
  }
  async function saveSession() {
    if (persistTimer !== null) {
      window.clearTimeout(persistTimer);
      persistTimer = null;
    }
    cacheSessionLocally();
    if (!hasTauri()) {
      return;
    }
    await persistAppState();
  }
  async function persistAppState() {
    const recentFiles = state.recent.slice(0, 20);
    const lastTabs = state.tabs.filter((tab) => !tab.closed).map((tab) => tab.filePath).slice(0, 20);
    cacheSessionLocally();
    try {
      await invoke("save_app_state", {
        state: { theme: state.theme, recent_files: recentFiles, last_tabs: lastTabs }
      });
    } catch (firstError) {
      try {
        await invoke("save_app_state", {
          state: { theme: state.theme, recentFiles, lastTabs }
        });
      } catch (secondError) {
        console.warn(
          "No se pudo guardar el estado de la aplicación",
          firstError,
          secondError
        );
      }
    }
  }
  function dedupePaths(paths) {
    const seen = /* @__PURE__ */ new Set();
    const unique = [];
    for (const rawPath of paths) {
      const filePath = typeof rawPath === "string" ? rawPath.trim() : "";
      if (!filePath) {
        continue;
      }
      const key = pathKey(filePath);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      unique.push(filePath);
    }
    return unique;
  }
  async function openPathsDeferred(paths, options = {}) {
    const unique = dedupePaths(paths);
    if (unique.length === 0) {
      return;
    }
    const created = [];
    for (const filePath of unique) {
      if (/\.uvplugin$/i.test(filePath)) {
        await installPackageFromPath(filePath);
        continue;
      }
      if (state.tabs.some((tab) => !tab.closed && samePath(tab.filePath, filePath))) {
        continue;
      }
      created.push(createDeferredTab(filePath, options.quiet === true));
    }
    if (created.length > 0) {
      renderTabBar();
      updateWorkspaceVisibility();
      updateStatusbar();
      updateSaveButton();
      updateTitle();
      saveStateSoon();
    }
    const preferredPath = options.preferredActivePath;
    let active = preferredPath ? state.tabs.find((tab) => !tab.closed && samePath(tab.filePath, preferredPath)) : void 0;
    if (!active) {
      active = created[created.length - 1];
    }
    if (!active) {
      const openTabs = state.tabs.filter((tab) => !tab.closed);
      active = openTabs[openTabs.length - 1];
    }
    if (active) {
      activateTab(active.id);
    }
  }
  async function openStartupFiles() {
    let launchArgs = [];
    try {
      const raw = await invoke("get_launch_args");
      launchArgs = Array.isArray(raw) ? raw.filter((item) => typeof item === "string" && item.length > 0) : [];
    } catch (error) {
      console.warn("No se pudieron leer los argumentos de arranque", error);
    }
    const launch = dedupePaths(launchArgs);
    const lastTabs = dedupePaths(state.lastTabs);
    const startupPaths = dedupePaths([
      ...lastTabs.slice(0, Math.max(0, 20 - launch.length)),
      ...launch
    ]);
    if (startupPaths.length === 0) {
      return;
    }
    const preferredActivePath = launch.length > 0 ? launch[launch.length - 1] : readLocalStorage(STORAGE_ACTIVE_TAB) ?? void 0;
    await openPathsDeferred(startupPaths, { preferredActivePath, quiet: true });
  }
  function activeTab() {
    if (!state.activeTabId) {
      return null;
    }
    return state.tabs.find((tab) => tab.id === state.activeTabId && !tab.closed) ?? null;
  }
  function createTabModel(filePath, meta, mode = "loading") {
    const pane = document.createElement("div");
    pane.className = `uv-tab-pane${mode === "deferred" ? " uv-tab-pane-deferred" : ""}`;
    const tab = {
      id: `tab-${++tabSequence}`,
      filePath,
      fileName: meta.name || baseName(filePath),
      extension: meta.extension || extensionOf(filePath),
      mode,
      plugin: null,
      instance: null,
      host: null,
      dirty: false,
      status: {},
      pane,
      container: null,
      closed: false
    };
    pane.dataset.tabId = tab.id;
    panesEl.appendChild(pane);
    state.tabs.push(tab);
    return tab;
  }
  function createDeferredTab(filePath, quiet) {
    const meta = fallbackFileMeta(filePath);
    const tab = createTabModel(filePath, meta, "deferred");
    tab.deferredQuiet = quiet;
    tab.pane.innerHTML = `
    <div class="uv-deferred-pane">
      ${fileIconSvg(tab.extension)}
      <p>Documento en espera</p>
    </div>`;
    return tab;
  }
  async function loadTab(tab) {
    if (tab.closed || tab.mode !== "deferred") {
      return;
    }
    if (tab.loadPromise) {
      return tab.loadPromise;
    }
    tab.loadPromise = (async () => {
      if (tab.closed) {
        return;
      }
      showLoadingPane(tab, "Abriendo documento…", tab.fileName);
      tab.pane.classList.remove("uv-tab-pane-deferred");
      renderTabBar();
      updateStatusbar();
      updateSaveButton();
      updateTitle();
      const meta = await fetchFileMeta(tab.filePath, tab.deferredQuiet === true);
      if (tab.closed) {
        return;
      }
      if (!meta) {
        await closeTab(tab.id, { force: true });
        return;
      }
      tab.fileName = meta.name || tab.fileName;
      tab.extension = meta.extension || tab.extension;
      addRecent(tab.filePath);
      renderTabBar();
      const plugin = await resolvePluginForTab(tab);
      if (tab.closed) {
        return;
      }
      if (plugin) {
        prefetchFile(tab.filePath);
        await mountPlugin(tab, plugin);
      } else {
        renderUnsupportedPane(tab);
        renderTabBar();
        updateStatusbar();
        updateSaveButton();
        updateTitle();
      }
      saveStateSoon();
    })().finally(() => {
      tab.loadPromise = void 0;
      scheduleInitialPrewarm();
    });
    return tab.loadPromise;
  }
  function activateTab(tabId) {
    const tab = state.tabs.find((item) => item.id === tabId && !item.closed);
    if (!tab) {
      return;
    }
    state.activeTabId = tabId;
    writeLocalStorage(STORAGE_ACTIVE_TAB, tab.filePath);
    for (const item of state.tabs) {
      item.pane.classList.toggle("active", item.id === tabId);
    }
    renderTabBar();
    updateWorkspaceVisibility();
    updateStatusbar();
    updateSaveButton();
    updateTitle();
    if (tab.mode === "deferred") {
      void loadTab(tab);
    }
  }
  function scheduleInitialPrewarm() {
    if (initialPrewarmDone) {
      return;
    }
    initialPrewarmDone = true;
    window.setTimeout(() => scheduleIdlePrewarm(), 250);
  }
  function scheduleIdlePrewarm(delay = 0) {
    if (idlePrewarmScheduled) {
      return;
    }
    if (!state.tabs.some((tab) => !tab.closed && tab.mode === "deferred")) {
      return;
    }
    idlePrewarmScheduled = true;
    const generation = idlePrewarmGeneration;
    window.setTimeout(() => {
      if (generation !== idlePrewarmGeneration) {
        return;
      }
      void runIdlePrewarm(generation);
    }, delay);
  }
  function cancelIdlePrewarm() {
    idlePrewarmGeneration += 1;
    idlePrewarmScheduled = false;
  }
  function whenIdle(callback) {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(() => callback(), { timeout: 1500 });
    } else {
      window.setTimeout(callback, 120);
    }
  }
  async function buildPrewarmQueue(generation) {
    const deferredTabs = state.tabs.filter(
      (tab) => !tab.closed && tab.mode === "deferred"
    );
    const queue = [];
    const seenPlugins = /* @__PURE__ */ new Set();
    for (const tab of deferredTabs) {
      if (generation !== idlePrewarmGeneration) {
        return [];
      }
      const plugin = await resolvePluginForTab(tab);
      if (plugin && plugin.enabled && !seenPlugins.has(plugin.manifest.id)) {
        seenPlugins.add(plugin.manifest.id);
        queue.push(plugin);
      }
    }
    return queue;
  }
  async function runIdlePrewarm(generation) {
    const queue = await buildPrewarmQueue(generation);
    if (generation !== idlePrewarmGeneration) {
      return;
    }
    const step = (index) => {
      if (generation !== idlePrewarmGeneration) {
        return;
      }
      if (index >= queue.length) {
        idlePrewarmScheduled = false;
        return;
      }
      whenIdle(() => {
        if (generation !== idlePrewarmGeneration) {
          return;
        }
        const plugin = queue[index];
        if (!plugin.enabled) {
          step(index + 1);
          return;
        }
        void loader.preload(plugin).finally(() => {
          if (generation !== idlePrewarmGeneration) {
            return;
          }
          window.setTimeout(() => step(index + 1), 150);
        });
      });
    };
    step(0);
  }
  function cancelHoverPrewarm(tabId) {
    if (tabId && hoverPrewarmTabId !== tabId) {
      return;
    }
    if (hoverPrewarmTimer !== null) {
      window.clearTimeout(hoverPrewarmTimer);
      hoverPrewarmTimer = null;
    }
    hoverPrewarmTabId = null;
  }
  function onTabPointerEnter(event) {
    const tabElement = event.target?.closest(".uv-tab");
    const tabId = tabElement?.dataset.tabId;
    if (!tabId) {
      return;
    }
    const tab = state.tabs.find((item) => item.id === tabId && !item.closed);
    if (!tab || tab.mode !== "deferred") {
      return;
    }
    cancelHoverPrewarm();
    hoverPrewarmTabId = tabId;
    hoverPrewarmTimer = window.setTimeout(() => {
      hoverPrewarmTimer = null;
      if (hoverPrewarmTabId !== tabId) {
        return;
      }
      hoverPrewarmTabId = null;
      if (tab.closed || tab.mode !== "deferred") {
        return;
      }
      void prewarmTabOnHover(tab);
    }, 40);
  }
  function onTabPointerLeave(event) {
    const tabElement = event.target?.closest(".uv-tab");
    const tabId = tabElement?.dataset.tabId;
    if (!tabId) {
      return;
    }
    if (event.relatedTarget instanceof Node && tabElement.contains(event.relatedTarget)) {
      return;
    }
    cancelHoverPrewarm(tabId);
  }
  async function prewarmTabOnHover(tab) {
    if (tab.closed || tab.mode !== "deferred") {
      return;
    }
    const plugin = await resolvePluginForTab(tab);
    if (!plugin || tab.closed || tab.mode !== "deferred") {
      return;
    }
    void loader.preload(plugin);
    void prefetchFile(tab.filePath);
  }
  function resetSpeculativeCaches() {
    cancelIdlePrewarm();
    clearAllPrefetchedBytes();
    if (state.tabs.some((tab) => !tab.closed && tab.mode === "deferred")) {
      scheduleIdlePrewarm(800);
    }
  }
  function updateWorkspaceVisibility() {
    const hasTabs = state.tabs.some((tab) => !tab.closed);
    const tabsPending = startupPending;
    if (tabsPending) {
      welcomeEl.hidden = true;
      panesEl.hidden = false;
      return;
    }
    welcomeEl.hidden = hasTabs;
    panesEl.hidden = !hasTabs;
  }
  function renderTabBar() {
    tabsEl.innerHTML = state.tabs.filter((tab) => !tab.closed).map((tab) => {
      const active = tab.id === state.activeTabId;
      const dirtyMark = tab.dirty ? '<span class="uv-tab-dirty" title="Cambios sin guardar">•</span>' : "";
      const modeClass = tab.mode === "loading" ? " uv-tab-loading" : tab.mode === "deferred" ? " uv-tab-deferred" : "";
      return `<div class="uv-tab${active ? " active" : ""}${modeClass}" role="tab" aria-selected="${active}" aria-busy="${tab.mode === "loading"}" tabindex="${active ? "0" : "-1"}" data-tab-id="${escapeAttr(tab.id)}" title="${escapeAttr(tab.filePath)}">
        <span class="uv-tab-icon ${fileKindClass(tab.extension)}">${fileIconSvg(tab.extension)}</span>
        <span class="uv-tab-title">${escapeHtml(tab.fileName)}</span>
        ${dirtyMark}
        <button type="button" class="uv-tab-close" title="Cerrar pestaña (Ctrl+W)" aria-label="Cerrar ${escapeAttr(tab.fileName)}">${icons.close}</button>
      </div>`;
    }).join("");
    scrollActiveTabIntoView();
    updateTabsOverflow();
    refreshTabsMenuIfOpen();
  }
  function scrollActiveTabIntoView() {
    if (!state.activeTabId) {
      return;
    }
    const activeEl = tabsEl.querySelector(
      `.uv-tab[data-tab-id="${state.activeTabId}"]`
    );
    if (!activeEl) {
      return;
    }
    const tabsRect = tabsEl.getBoundingClientRect();
    const tabRect = activeEl.getBoundingClientRect();
    const left = tabRect.left - tabsRect.left + tabsEl.scrollLeft;
    const right = left + tabRect.width;
    if (left < tabsEl.scrollLeft) {
      tabsEl.scrollLeft = Math.max(0, left);
    } else if (right > tabsEl.scrollLeft + tabsEl.clientWidth) {
      tabsEl.scrollLeft = Math.max(0, right - tabsEl.clientWidth);
    }
  }
  function centerTabInTabs(tabId) {
    const tabEl = tabsEl.querySelector(`.uv-tab[data-tab-id="${tabId}"]`);
    if (!tabEl) {
      return;
    }
    const tabsRect = tabsEl.getBoundingClientRect();
    const tabRect = tabEl.getBoundingClientRect();
    const left = tabRect.left - tabsRect.left + tabsEl.scrollLeft;
    const maxScroll = Math.max(0, tabsEl.scrollWidth - tabsEl.clientWidth);
    const target = Math.max(
      0,
      Math.min(maxScroll, left - (tabsEl.clientWidth - tabRect.width) / 2)
    );
    animateTabsScroll(target);
  }
  function animateTabsScroll(target) {
    if (tabsScrollFrame) {
      cancelAnimationFrame(tabsScrollFrame);
      tabsScrollFrame = 0;
    }
    const start = tabsEl.scrollLeft;
    const distance = target - start;
    if (Math.abs(distance) < 1) {
      return;
    }
    const duration = Math.min(260, 120 + Math.abs(distance) * 0.3);
    const startTime = performance.now();
    const step = (now) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      tabsEl.scrollLeft = start + distance * eased;
      if (progress < 1) {
        tabsScrollFrame = requestAnimationFrame(step);
      } else {
        tabsScrollFrame = 0;
        updateTabsOverflow();
      }
    };
    tabsScrollFrame = requestAnimationFrame(step);
  }
  function cycleTab(delta) {
    if (state.tabs.length < 2) {
      return;
    }
    const index = state.tabs.findIndex((tab) => tab.id === state.activeTabId);
    const nextIndex = (index + delta + state.tabs.length) % state.tabs.length;
    const next = state.tabs[nextIndex];
    if (next) {
      activateTab(next.id);
    }
  }
  function setTabDirty(tab, dirty) {
    if (tab.dirty === dirty) {
      return;
    }
    tab.dirty = dirty;
    renderTabBar();
    if (state.activeTabId === tab.id) {
      updateTitle();
    }
  }
  function setTabStatus(tab, items) {
    tab.status = {
      left: items.left,
      center: items.center,
      right: items.right
    };
    if (state.activeTabId === tab.id) {
      updateStatusbar();
    }
  }
  function updateTitle() {
    const tab = activeTab();
    const title = tab ? `${tab.fileName}${tab.dirty ? " •" : ""} — Visor Universal` : "Visor Universal";
    document.title = title;
    try {
      const currentWindow = window.__TAURI__?.window?.getCurrentWindow?.();
      if (currentWindow?.setTitle) {
        const result = currentWindow.setTitle(title);
        if (result && typeof result.catch === "function") {
          result.catch(() => {
          });
        }
      }
    } catch {
    }
  }
  function updateSaveButton() {
    const tab = activeTab();
    const canSave = !!tab && tab.mode === "ready" && !!tab.instance && (typeof tab.instance.save === "function" || typeof tab.instance.saveAs === "function");
    saveBtn.disabled = !canSave;
    saveBtn.title = canSave ? "Guardar documento (Ctrl+S)" : "No hay un documento guardable activo";
  }
  function updateStatusbar() {
    const tab = activeTab();
    statusLeftEl.textContent = "";
    statusCenterEl.textContent = "";
    statusRightEl.textContent = "";
    statusPluginEl.classList.remove("uv-status-plugin-ready");
    if (!tab) {
      statusLeftEl.textContent = hasTauri() ? "Listo" : "Modo navegador · Tauri no disponible";
      statusCenterEl.textContent = "Ningún documento abierto";
      const enabledCount = state.plugins.filter((plugin) => plugin.enabled).length;
      statusRightEl.textContent = `${enabledCount} ${plural(enabledCount, "plugin activo", "plugins activos")}`;
      statusPluginEl.textContent = "Visor Universal";
      return;
    }
    switch (tab.mode) {
      case "deferred":
        statusLeftEl.textContent = "En espera";
        statusCenterEl.textContent = tab.fileName;
        statusRightEl.textContent = "Se cargará al activar";
        break;
      case "loading":
        statusLeftEl.textContent = "Cargando…";
        statusCenterEl.textContent = tab.fileName;
        break;
      case "unsupported":
        statusLeftEl.textContent = tab.extension ? `Extensión ${extensionLabel(tab.extension)} no compatible` : "Documento sin extensión no compatible";
        statusCenterEl.textContent = tab.fileName;
        break;
      case "error":
        statusLeftEl.textContent = "Error al cargar el documento";
        statusCenterEl.textContent = tab.fileName;
        break;
      case "ready":
        statusLeftEl.textContent = tab.status.left ?? "";
        statusCenterEl.textContent = tab.status.center ?? "";
        statusRightEl.textContent = tab.status.right ?? "";
        break;
    }
    if (tab.plugin && tab.mode === "ready") {
      statusPluginEl.textContent = `Plugin: ${tab.plugin.manifest.name} v${tab.plugin.manifest.version}`;
      statusPluginEl.classList.add("uv-status-plugin-ready");
    } else if (tab.plugin && (tab.mode === "loading" || tab.mode === "error")) {
      statusPluginEl.textContent = `Plugin: ${tab.plugin.manifest.name} v${tab.plugin.manifest.version}`;
    } else {
      statusPluginEl.textContent = tab.mode === "unsupported" ? "Sin plugin compatible" : "Visor Universal";
    }
  }
  async function openFileDialog() {
    try {
      const path = await invoke("open_file_dialog", {
        filters: buildOpenFilters()
      });
      if (path) {
        await openFile(path);
      }
    } catch (error) {
      notify(`No se pudo abrir el selector de archivos: ${errorMessage(error)}`, "error");
    }
  }
  function buildOpenFilters() {
    const extensions = enabledExtensions();
    const filters = [];
    if (extensions.length > 0) {
      filters.push({ name: "Documentos compatibles", extensions });
    }
    filters.push({ name: "Todos los archivos", extensions: ["*"] });
    return filters;
  }
  function enabledExtensions() {
    return Array.from(
      new Set(
        state.plugins.filter((plugin) => plugin.enabled).flatMap((plugin) => plugin.manifest.extensions)
      )
    ).sort((a, b) => a.localeCompare(b, "es"));
  }
  function defaultSaveFilters(plugin) {
    const filters = [];
    if (plugin.manifest.extensions.length > 0) {
      filters.push({ name: plugin.manifest.name, extensions: plugin.manifest.extensions });
    }
    filters.push({ name: "Todos los archivos", extensions: ["*"] });
    return filters;
  }
  async function fetchFileMeta(filePath, silent) {
    try {
      return normalizeFileMeta(
        await invoke("get_file_metadata", { path: filePath }),
        filePath
      );
    } catch (error) {
      const message = errorMessage(error);
      const missing = /no such file|no existe|os error 2|cannot find|not found/i.test(message);
      if (missing) {
        if (!silent) {
          notify(
            `No se pudo abrir «${baseName(filePath)}»: el archivo ya no existe o no es accesible.`,
            "error"
          );
        }
        const previousLength = state.recent.length;
        state.recent = state.recent.filter((item) => !samePath(item, filePath));
        if (state.recent.length !== previousLength) {
          renderWelcomeView();
        }
        saveStateSoon();
        return null;
      }
      console.warn(`No se pudieron leer los metadatos de «${filePath}»`, error);
      return fallbackFileMeta(filePath);
    }
  }
  function pathKey(filePath) {
    return filePath.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  }
  function prefetchFile(filePath) {
    const key = pathKey(filePath);
    const existing = prefetchedBytes.get(key);
    if (existing) {
      return existing;
    }
    const promise = invoke("read_file_bytes", { path: filePath }).then(
      (raw) => toUint8Array(raw)
    );
    prefetchedBytes.set(key, promise);
    clearPrefetchTimer(key);
    prefetchExpiry.set(
      key,
      window.setTimeout(() => {
        prefetchExpiry.delete(key);
        if (prefetchedBytes.get(key) === promise) {
          prefetchedBytes.delete(key);
        }
      }, PREFETCH_TTL_MS)
    );
    promise.catch(() => {
      if (prefetchedBytes.get(key) === promise) {
        prefetchedBytes.delete(key);
        clearPrefetchTimer(key);
      }
    });
    return promise;
  }
  function takePrefetchedBytes(filePath) {
    const key = pathKey(filePath);
    const pending = prefetchedBytes.get(key);
    if (!pending) {
      return null;
    }
    prefetchedBytes.delete(key);
    clearPrefetchTimer(key);
    return pending;
  }
  function clearPrefetchTimer(key) {
    const timer = prefetchExpiry.get(key);
    if (timer !== void 0) {
      window.clearTimeout(timer);
      prefetchExpiry.delete(key);
    }
  }
  function clearPrefetchedBytes(filePath) {
    const key = pathKey(filePath);
    prefetchedBytes.delete(key);
    clearPrefetchTimer(key);
  }
  function clearAllPrefetchedBytes() {
    for (const key of Array.from(prefetchedBytes.keys())) {
      clearPrefetchTimer(key);
    }
    prefetchedBytes.clear();
  }
  async function openFile(filePath, options = {}) {
    if (/\.uvplugin$/i.test(filePath)) {
      await installPackageFromPath(filePath);
      return;
    }
    const existing = state.tabs.find((tab) => !tab.closed && samePath(tab.filePath, filePath));
    if (existing) {
      if (options.activate !== false) {
        activateTab(existing.id);
      }
      return;
    }
    const key = pathKey(filePath);
    if (openInFlight.has(key)) {
      return;
    }
    openInFlight.add(key);
    try {
      const meta = await fetchFileMeta(filePath, options.silent === true);
      if (!meta) {
        return;
      }
      const tab = createTabModel(filePath, meta);
      showLoadingPane(tab, "Abriendo documento…", tab.fileName);
      renderTabBar();
      if (options.activate !== false) {
        activateTab(tab.id);
      } else {
        updateWorkspaceVisibility();
      }
      addRecent(filePath);
      const plugin = await resolvePluginForTab(tab);
      if (tab.closed) {
        return;
      }
      if (plugin) {
        await mountPlugin(tab, plugin);
      } else {
        renderUnsupportedPane(tab);
        renderTabBar();
        updateStatusbar();
        updateSaveButton();
        updateTitle();
      }
      saveStateSoon();
    } finally {
      openInFlight.delete(key);
    }
  }
  async function resolvePluginForTab(tab) {
    try {
      const raw = await invoke("resolve_plugin_for_path", { path: tab.filePath });
      if (raw) {
        const info = normalizePluginInfo(raw);
        if (info.enabled && info.manifest.id) {
          return info;
        }
      }
    } catch (error) {
      console.warn(`No se pudo resolver el plugin para «${tab.filePath}»`, error);
    }
    return state.plugins.find(
      (plugin) => plugin.enabled && plugin.manifest.extensions.includes(tab.extension)
    ) ?? null;
  }
  function showLoadingPane(tab, title, subtitle) {
    tab.mode = "loading";
    tab.pane.classList.remove("uv-tab-pane-ready", "uv-tab-pane-deferred");
    tab.pane.innerHTML = `
    <div class="uv-state-view uv-state-loading">
      <div class="uv-spinner"></div>
      <h2>${escapeHtml(title)}</h2>
      <p>${escapeHtml(subtitle)}</p>
    </div>`;
  }
  async function mountPlugin(tab, plugin) {
    if (tab.closed) {
      return;
    }
    tab.mode = "loading";
    tab.plugin = plugin;
    tab.instance = null;
    tab.host = null;
    tab.errorMessage = void 0;
    tab.pane.classList.remove("uv-tab-pane-ready", "uv-tab-pane-error", "uv-tab-pane-deferred");
    tab.pane.innerHTML = "";
    const container = document.createElement("div");
    container.className = "uv-plugin-container";
    tab.container = container;
    tab.pane.appendChild(container);
    const loading = document.createElement("div");
    loading.className = "uv-plugin-loading";
    loading.innerHTML = `<div class="uv-spinner"></div><span>Cargando ${escapeHtml(plugin.manifest.name)}…</span>`;
    tab.pane.appendChild(loading);
    renderTabBar();
    updateStatusbar();
    updateSaveButton();
    updateTitle();
    const host = createHostContext(tab, plugin);
    tab.host = host;
    try {
      void prefetchFile(tab.filePath);
      const instance = await loader.instantiate(plugin, container, host);
      if (tab.closed) {
        await destroyInstance(instance);
        return;
      }
      tab.instance = instance;
      tab.mode = "ready";
      tab.pane.classList.add("uv-tab-pane-ready");
      loading.remove();
      renderTabBar();
      updateStatusbar();
      updateSaveButton();
      updateTitle();
      scheduleInitialPrewarm();
    } catch (error) {
      if (tab.closed) {
        return;
      }
      loading.remove();
      tab.mode = "error";
      tab.errorMessage = errorMessage(error);
      tab.instance = null;
      tab.container = null;
      renderErrorPane(tab);
      renderTabBar();
      updateStatusbar();
      updateSaveButton();
      updateTitle();
      notify(`No se pudo cargar «${tab.fileName}»: ${tab.errorMessage}`, "error");
    }
  }
  function createHostContext(tab, plugin) {
    return new HostContext({
      plugin,
      getFilePath: () => tab.filePath,
      getFileName: () => tab.fileName,
      getTheme: () => state.effectiveTheme,
      readFile: async (path) => {
        const targetPath = path ?? tab.filePath;
        const prefetched = takePrefetchedBytes(targetPath);
        if (prefetched) {
          return prefetched;
        }
        return toUint8Array(
          await invoke("read_file_bytes", { path: targetPath })
        );
      },
      listSiblingFiles: async (extensions) => {
        const raw = await invoke("list_sibling_files", {
          path: tab.filePath,
          extensions: extensions ?? []
        });
        return Array.isArray(raw) ? raw.filter((item) => typeof item === "string") : [];
      },
      copyImage: async (pngBytes, options) => {
        const base64Png = bytesToBase64(toUint8Array(pngBytes));
        await invoke("copy_image_to_clipboard", {
          base64Png,
          fileName: options?.fileName ?? null,
          sourcePath: options?.sourcePath ?? null
        });
      },
      saveFile: async (bytes, targetPath) => {
        const base64Data = bytesToBase64(toUint8Array(bytes));
        await invoke("write_file_base64", { path: targetPath, base64Data });
        if (!samePath(targetPath, tab.filePath) && extensionOf(targetPath) === tab.extension) {
          updateTabPath(tab, targetPath);
        }
      },
      pickFile: async (filters) => invoke("open_file_dialog", {
        filters: filters ?? [{ name: "Todos los archivos", extensions: ["*"] }]
      }),
      pickSavePath: async (defaultName, filters) => invoke("save_file_dialog", {
        defaultName,
        filters: filters ?? defaultSaveFilters(plugin)
      }),
      setDirty: (dirty) => setTabDirty(tab, dirty),
      setStatus: (items) => setTabStatus(tab, items),
      notify: (message, level) => notify(message, level ?? "info"),
      invokeBackend: (method, params) => invoke("invoke_plugin_backend", {
        pluginId: plugin.manifest.id,
        method,
        params: params ?? null
      })
    });
  }
  function updateTabPath(tab, newPath) {
    clearPrefetchedBytes(tab.filePath);
    tab.filePath = newPath;
    tab.fileName = baseName(newPath);
    tab.extension = extensionOf(newPath);
    addRecent(newPath);
    renderTabBar();
    updateStatusbar();
    updateTitle();
    saveStateSoon();
  }
  async function destroyInstance(instance) {
    if (!instance) {
      return;
    }
    try {
      if (typeof instance.destroy === "function") {
        await instance.destroy();
      }
    } catch (error) {
      console.warn("Error al destruir la instancia de un plugin", error);
    }
  }
  function renderUnsupportedPane(tab) {
    tab.mode = "unsupported";
    tab.instance = null;
    tab.container = null;
    tab.pane.classList.remove("uv-tab-pane-ready", "uv-tab-pane-deferred");
    const extension = tab.extension;
    const disabledPlugin = state.plugins.find(
      (plugin) => !plugin.enabled && plugin.manifest.extensions.includes(extension)
    ) ?? null;
    const actions = disabledPlugin ? `<button type="button" class="uv-btn uv-btn-primary" data-action="enable">${icons.check}<span>Activar «${escapeHtml(disabledPlugin.manifest.name)}»</span></button>
       <button type="button" class="uv-btn" data-action="plugins">${icons.plugins}<span>Instalar plugin…</span></button>
       <button type="button" class="uv-btn uv-btn-ghost" data-action="close">Cerrar pestaña</button>` : `<button type="button" class="uv-btn uv-btn-primary" data-action="plugins">${icons.plugins}<span>Instalar plugin…</span></button>
       <button type="button" class="uv-btn uv-btn-ghost" data-action="close">Cerrar pestaña</button>`;
    tab.pane.innerHTML = `
    <div class="uv-state-view uv-unsupported">
      <div class="uv-state-icon ${fileKindClass(extension)}">${fileIconSvg(extension)}</div>
      <span class="uv-state-eyebrow">${escapeHtml(tab.fileName)}</span>
      <h2>Extensión no soportada</h2>
      <p>Ningún plugin activo puede abrir archivos <strong>${escapeHtml(extensionLabel(extension))}</strong>.</p>
      ${disabledPlugin ? `<div class="uv-state-note">El plugin <strong>${escapeHtml(disabledPlugin.manifest.name)}</strong> está instalado pero desactivado.</div>` : '<div class="uv-state-note">Instala un plugin compatible o arrastra un paquete <code>.uvplugin</code> a la ventana.</div>'}
      <div class="uv-state-actions">${actions}</div>
      <p class="uv-state-hint">Los plugins se instalan al instante, sin reiniciar la aplicación.</p>
    </div>`;
    tab.pane.querySelectorAll('[data-action="plugins"]').forEach((element) => {
      element.addEventListener("click", () => pluginManager?.open());
    });
    tab.pane.querySelector('[data-action="enable"]')?.addEventListener("click", () => {
      if (disabledPlugin) {
        void setPluginEnabled(disabledPlugin, true).catch(() => {
        });
      }
    });
    tab.pane.querySelector('[data-action="close"]')?.addEventListener("click", () => {
      void closeTab(tab.id, { force: true });
    });
  }
  function renderErrorPane(tab) {
    tab.mode = "error";
    tab.container = null;
    tab.pane.classList.remove("uv-tab-pane-ready", "uv-tab-pane-deferred");
    tab.pane.innerHTML = `
    <div class="uv-state-view uv-error">
      <div class="uv-state-icon uv-state-icon-danger">${icons.warning}</div>
      <span class="uv-state-eyebrow">${escapeHtml(tab.fileName)}</span>
      <h2>No se pudo abrir el documento</h2>
      <p>El plugin encontró un problema al cargar este archivo.</p>
      <pre class="uv-error-detail">${escapeHtml(tab.errorMessage ?? "Error desconocido")}</pre>
      <div class="uv-state-actions">
        <button type="button" class="uv-btn uv-btn-primary" data-action="retry">${icons.refresh}<span>Reintentar</span></button>
        <button type="button" class="uv-btn" data-action="plugins">${icons.plugins}<span>Gestionar plugins…</span></button>
        <button type="button" class="uv-btn uv-btn-ghost" data-action="close">Cerrar pestaña</button>
      </div>
    </div>`;
    tab.pane.querySelector('[data-action="retry"]')?.addEventListener("click", () => {
      void retryTab(tab);
    });
    tab.pane.querySelector('[data-action="plugins"]')?.addEventListener("click", () => {
      pluginManager?.open();
    });
    tab.pane.querySelector('[data-action="close"]')?.addEventListener("click", () => {
      void closeTab(tab.id, { force: true });
    });
  }
  async function retryTab(tab) {
    showLoadingPane(tab, "Reintentando…", tab.fileName);
    updateStatusbar();
    const plugin = await resolvePluginForTab(tab);
    if (tab.closed) {
      return;
    }
    if (plugin) {
      await mountPlugin(tab, plugin);
      return;
    }
    renderUnsupportedPane(tab);
    renderTabBar();
    updateStatusbar();
    updateSaveButton();
    updateTitle();
  }
  async function saveActive(asCopy) {
    const tab = activeTab();
    if (!tab) {
      notify("No hay ningún documento abierto.", "warning");
      return;
    }
    if (tab.mode !== "ready" || !tab.instance) {
      notify("Este documento no tiene un plugin activo que pueda guardarlo.", "warning");
      return;
    }
    const instance = tab.instance;
    try {
      if (asCopy) {
        if (!instance.saveAs) {
          notify("Este plugin no admite «Guardar como».", "warning");
          return;
        }
        const saved = await instance.saveAs();
        if (saved) {
          setTabDirty(tab, false);
        } else {
          notify("El plugin no confirmó el guardado del documento.", "warning");
        }
        return;
      }
      if (instance.save) {
        const saved = await instance.save();
        if (saved) {
          setTabDirty(tab, false);
        } else {
          notify("El plugin no confirmó el guardado del documento.", "warning");
        }
        return;
      }
      if (instance.saveAs) {
        const saved = await instance.saveAs();
        if (saved) {
          setTabDirty(tab, false);
        } else {
          notify("El plugin no confirmó el guardado del documento.", "warning");
        }
        return;
      }
      notify("Este plugin no permite guardar cambios.", "warning");
    } catch (error) {
      notify(`No se pudo guardar «${tab.fileName}»: ${errorMessage(error)}`, "error");
    }
  }
  async function saveTab(tab, asCopy) {
    const instance = tab.instance;
    if (!instance) {
      notify(
        "El plugin no permite guardar cambios. Elige «Descartar cambios» para cerrar la pestaña.",
        "warning"
      );
      return false;
    }
    try {
      let saved = false;
      if (asCopy) {
        if (!instance.saveAs) {
          notify("Este plugin no admite «Guardar como».", "warning");
          return false;
        }
        saved = await instance.saveAs();
      } else if (instance.save) {
        saved = await instance.save();
      } else if (instance.saveAs) {
        saved = await instance.saveAs();
      } else {
        notify(
          "El plugin no permite guardar cambios. Elige «Descartar cambios» para cerrar la pestaña.",
          "warning"
        );
        return false;
      }
      if (saved) {
        setTabDirty(tab, false);
        return true;
      }
      notify("El plugin no confirmó el guardado. La pestaña sigue abierta.", "warning");
      return false;
    } catch (error) {
      notify(`No se pudo guardar «${tab.fileName}»: ${errorMessage(error)}`, "error");
      return false;
    }
  }
  async function saveTabForClose(tab) {
    return saveTab(tab, false);
  }
  async function closeTab(tabId, options = {}) {
    const tab = state.tabs.find((item) => item.id === tabId && !item.closed);
    if (!tab || tab.busy) {
      return;
    }
    cancelHoverPrewarm(tab.id);
    clearPrefetchedBytes(tab.filePath);
    tab.busy = true;
    try {
      if (!options.force && tab.dirty) {
        const decision = await showSaveDiscardCancel(tab.fileName);
        if (decision === "cancel") {
          return;
        }
        if (decision === "save") {
          const saved = await saveTabForClose(tab);
          if (!saved) {
            return;
          }
        }
      }
      tab.closed = true;
      await destroyInstance(tab.instance);
      tab.instance = null;
      tab.host = null;
      tab.pane.remove();
      const index = state.tabs.indexOf(tab);
      if (index >= 0) {
        state.tabs.splice(index, 1);
      }
      if (state.activeTabId === tabId) {
        state.activeTabId = null;
        const next = state.tabs[Math.min(index, state.tabs.length - 1)];
        if (next) {
          activateTab(next.id);
        } else {
          updateWorkspaceVisibility();
          renderTabBar();
          updateStatusbar();
          updateSaveButton();
          updateTitle();
        }
      } else {
        renderTabBar();
        updateWorkspaceVisibility();
      }
      saveStateSoon();
    } finally {
      tab.busy = false;
    }
  }
  async function refreshPlugins(options = {}) {
    const sequence = ++refreshSequence;
    try {
      const raw = await invoke("list_plugins");
      if (sequence !== refreshSequence) {
        return;
      }
      const list = Array.isArray(raw) ? raw : [];
      state.plugins = list.map(normalizePluginInfo).filter((plugin) => plugin.manifest.id.length > 0).sort((a, b) => a.manifest.name.localeCompare(b.manifest.name, "es"));
    } catch (error) {
      if (sequence !== refreshSequence) {
        return;
      }
      if (!options.silent) {
        notify(`No se pudo cargar la lista de plugins: ${errorMessage(error)}`, "error");
      }
      console.warn("No se pudo cargar la lista de plugins", error);
      state.plugins = [];
    }
    updatePluginBadge();
    renderWelcomeView();
    pluginManager?.refresh();
    await refreshUnsupportedTabs();
  }
  async function refreshUnsupportedTabs() {
    const unsupported = state.tabs.filter((tab) => !tab.closed && tab.mode === "unsupported");
    for (const tab of unsupported) {
      const plugin = await resolvePluginForTab(tab);
      if (tab.closed) {
        continue;
      }
      if (plugin) {
        await mountPlugin(tab, plugin);
      } else {
        renderUnsupportedPane(tab);
      }
    }
    if (unsupported.length > 0) {
      renderTabBar();
      updateStatusbar();
      updateSaveButton();
      updateTitle();
    }
  }
  function updatePluginBadge() {
    const enabledCount = state.plugins.filter((plugin) => plugin.enabled).length;
    pluginsBadgeEl.textContent = String(enabledCount);
    pluginsBadgeEl.classList.toggle("uv-badge-muted", enabledCount === 0);
    pluginsBtn.title = `Gestionar plugins (Ctrl+Shift+P) — ${enabledCount} ${plural(enabledCount, "activo", "activos")}`;
    pluginsBtn.setAttribute(
      "aria-label",
      `Gestionar plugins, ${enabledCount} ${plural(enabledCount, "activo", "activos")}`
    );
  }
  function renderWelcomeView() {
    if (newDocMenuOpen && newDocMenuAnchor && welcomeEl.contains(newDocMenuAnchor)) {
      closeNewDocumentMenu();
    }
    renderWelcome(welcomeEl, state.plugins, state.recent, {
      openDocument: () => {
        void openFileDialog();
      },
      createDocument: (anchor) => {
        toggleNewDocumentMenu(anchor);
      },
      openPlugins: () => {
        pluginManager?.open();
      },
      openRecent: (path) => {
        void openFile(path);
      },
      clearRecent: () => {
        void clearRecent();
      }
    });
  }
  function addRecent(filePath) {
    if (!filePath) {
      return;
    }
    const previous = state.recent;
    const next = [filePath, ...previous.filter((item) => !samePath(item, filePath))].slice(0, 12);
    state.recent = next;
    const changed = previous.length !== next.length || next.some((item, index) => !samePath(item, previous[index] ?? ""));
    if (changed) {
      renderWelcomeView();
      saveStateSoon();
    }
  }
  async function clearRecent() {
    if (state.recent.length === 0) {
      return;
    }
    const confirmed = await showConfirm({
      title: "¿Borrar la lista de archivos recientes?",
      message: `Se quitarán ${state.recent.length} ${plural(state.recent.length, "entrada", "entradas")} de la lista.`,
      detail: "Los archivos no se borrarán del disco.",
      confirmLabel: "Borrar lista",
      cancelLabel: "Cancelar",
      danger: true,
      icon: "warning"
    });
    if (!confirmed) {
      return;
    }
    state.recent = [];
    renderWelcomeView();
    saveStateSoon();
  }
  async function installPackageDialog() {
    try {
      const path = await invoke("open_plugin_package_dialog");
      if (path) {
        await installPackageFromPath(path);
      }
    } catch (error) {
      notify(`No se pudo abrir el selector de paquetes: ${errorMessage(error)}`, "error");
    }
  }
  async function installFolderDialog() {
    try {
      const path = await invoke("open_plugin_folder_dialog");
      if (path) {
        await installFolderFromPath(path);
      }
    } catch (error) {
      notify(`No se pudo abrir el selector de carpetas: ${errorMessage(error)}`, "error");
    }
  }
  async function installPackageFromPath(packagePath) {
    if (installInProgress) {
      notify("Ya hay una instalación de plugin en curso.", "warning");
      return;
    }
    installInProgress = true;
    try {
      const raw = await invoke("install_plugin_package", {
        packagePath
      });
      const info = normalizePluginInfo(raw);
      if (info.manifest.id) {
        loader.invalidate(info.manifest.id);
        resetSpeculativeCaches();
      }
      notify(
        `Plugin «${info.manifest.name}» v${info.manifest.version} instalado correctamente.`,
        "success"
      );
      await refreshPlugins({ silent: true });
    } catch (error) {
      notify(`No se pudo instalar el plugin: ${errorMessage(error)}`, "error");
    } finally {
      installInProgress = false;
    }
  }
  async function installFolderFromPath(folderPath) {
    if (installInProgress) {
      notify("Ya hay una instalación de plugin en curso.", "warning");
      return;
    }
    installInProgress = true;
    try {
      const raw = await invoke("install_plugin_dir", { dirPath: folderPath });
      const info = normalizePluginInfo(raw);
      if (info.manifest.id) {
        loader.invalidate(info.manifest.id);
        resetSpeculativeCaches();
      }
      notify(
        `Plugin «${info.manifest.name}» v${info.manifest.version} instalado correctamente.`,
        "success"
      );
      await refreshPlugins({ silent: true });
    } catch (error) {
      notify(`No se pudo instalar el plugin: ${errorMessage(error)}`, "error");
    } finally {
      installInProgress = false;
    }
  }
  async function setPluginEnabled(plugin, enabled) {
    try {
      await invoke("set_plugin_enabled", { pluginId: plugin.manifest.id, enabled });
      resetSpeculativeCaches();
      notify(
        `Plugin «${plugin.manifest.name}» ${enabled ? "activado" : "desactivado"}.`,
        "success"
      );
      await refreshPlugins({ silent: true });
    } catch (error) {
      notify(
        `No se pudo ${enabled ? "activar" : "desactivar"} «${plugin.manifest.name}»: ${errorMessage(error)}`,
        "error"
      );
      throw error;
    }
  }
  async function uninstallPlugin(plugin) {
    try {
      await invoke("uninstall_plugin", { pluginId: plugin.manifest.id });
      loader.invalidate(plugin.manifest.id);
      resetSpeculativeCaches();
      notify(`Plugin «${plugin.manifest.name}» desinstalado.`, "success");
      await refreshPlugins({ silent: true });
    } catch (error) {
      notify(
        `No se pudo desinstalar «${plugin.manifest.name}»: ${errorMessage(error)}`,
        "error"
      );
      throw error;
    }
  }
  async function installOpenFilesListener() {
    await listen("visor://open-files", (payload) => {
      const paths = extractOpenPaths(payload);
      if (paths.length === 0) {
        return;
      }
      if (startupPending) {
        pendingOpenPaths.push(...paths);
        return;
      }
      void handleOpenFiles(paths);
    });
  }
  function extractOpenPaths(payload) {
    const raw = Array.isArray(payload) ? payload : payload && typeof payload === "object" ? payload.paths : void 0;
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw.filter(
      (item) => typeof item === "string" && item.trim().length > 0
    );
  }
  async function handleOpenFiles(paths) {
    for (const rawPath of paths) {
      const filePath = rawPath.trim();
      if (!filePath) {
        continue;
      }
      if (/\.uvplugin$/i.test(filePath)) {
        await installPackageFromPath(filePath);
        continue;
      }
      await openFile(filePath);
    }
  }
  async function installCloseRequestedListener() {
    await listen("visor://close-requested", () => {
      void handleCloseRequested();
    });
  }
  async function handleCloseRequested() {
    if (exitDialogOpen) {
      return;
    }
    exitDialogOpen = true;
    try {
      if (startupPending) {
        await startupDone;
      }
      const dirtyTabs = state.tabs.filter((tab) => !tab.closed && tab.dirty);
      if (dirtyTabs.length === 0) {
        await saveSession();
        await requestCloseWindow();
        return;
      }
      const decision = await showExitDialog(
        dirtyTabs.map((tab) => ({ fileName: tab.fileName, filePath: tab.filePath }))
      );
      if (decision === "cancel") {
        return;
      }
      if (decision === "discard") {
        markTabsClean(dirtyTabs);
        await saveSession();
        await requestCloseWindow();
        return;
      }
      for (const tab of dirtyTabs) {
        if (tab.closed) {
          continue;
        }
        const saved = await saveTab(tab, false);
        if (!saved) {
          if (!tab.closed) {
            activateTab(tab.id);
          }
          notify(
            `El cierre se ha cancelado: no se pudieron guardar los cambios de «${tab.fileName}».`,
            "warning"
          );
          return;
        }
      }
      await saveSession();
      await requestCloseWindow();
    } finally {
      exitDialogOpen = false;
    }
  }
  function markTabsClean(tabs) {
    let changed = false;
    for (const tab of tabs) {
      if (!tab.closed && tab.dirty) {
        tab.dirty = false;
        changed = true;
      }
    }
    if (changed) {
      renderTabBar();
      updateTitle();
    }
  }
  async function requestCloseWindow() {
    try {
      await invoke("confirm_close_window");
    } catch (error) {
      notify(`No se pudo cerrar la ventana: ${errorMessage(error)}`, "error");
    }
  }
  async function installNativeDragAndDrop() {
    const showDrop = () => appEl.classList.add("uv-dragging");
    const hideDrop = () => appEl.classList.remove("uv-dragging");
    await listen("tauri://drag-enter", showDrop);
    await listen("tauri://drag-over", showDrop);
    await listen("tauri://drag-leave", hideDrop);
    await listen("tauri://drag-drop", (payload) => {
      hideDrop();
      const paths = Array.isArray(payload?.paths) ? payload.paths.filter((item) => typeof item === "string") : [];
      if (paths.length > 0) {
        void handleDroppedPaths(paths);
      }
    });
  }
  function wireDomDragAndDrop() {
    const hasFiles = (event) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
    window.addEventListener("dragenter", (event) => {
      if (!hasFiles(event)) {
        return;
      }
      event.preventDefault();
      domDragDepth += 1;
      appEl.classList.add("uv-dragging");
    });
    window.addEventListener("dragover", (event) => {
      if (!hasFiles(event)) {
        return;
      }
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = "copy";
      }
    });
    window.addEventListener("dragleave", () => {
      domDragDepth = Math.max(0, domDragDepth - 1);
      if (domDragDepth === 0) {
        appEl.classList.remove("uv-dragging");
      }
    });
    window.addEventListener("drop", (event) => {
      if (!hasFiles(event)) {
        return;
      }
      event.preventDefault();
      domDragDepth = 0;
      appEl.classList.remove("uv-dragging");
      const files = event.dataTransfer ? Array.from(event.dataTransfer.files) : [];
      const paths = files.map((file) => file.path).filter((path) => typeof path === "string" && path.length > 0);
      if (paths.length > 0) {
        void handleDroppedPaths(paths);
      } else {
        notify("No se pudieron obtener las rutas de los archivos arrastrados.", "warning");
      }
    });
  }
  async function handleDroppedPaths(paths) {
    appEl.classList.remove("uv-dragging");
    const documentPaths = [];
    for (const rawPath of paths) {
      const filePath = rawPath.trim();
      if (!filePath) {
        continue;
      }
      if (/\.uvplugin$/i.test(filePath)) {
        await installPackageFromPath(filePath);
        continue;
      }
      if (/\.zip$/i.test(filePath)) {
        const install = await showConfirm({
          title: "¿Instalar paquete de plugin?",
          message: `«${baseName(filePath)}» es un archivo ZIP. ¿Quieres instalarlo como plugin de Visor Universal?`,
          confirmLabel: "Instalar plugin",
          cancelLabel: "Abrir como documento",
          icon: "info"
        });
        if (install) {
          await installPackageFromPath(filePath);
          continue;
        }
      }
      documentPaths.push(filePath);
    }
    if (documentPaths.length > 1) {
      await openPathsDeferred(documentPaths, {
        preferredActivePath: documentPaths[documentPaths.length - 1],
        quiet: false
      });
      return;
    }
    if (documentPaths.length === 1) {
      await openFile(documentPaths[0]);
    }
  }
  function installKeyboardShortcuts() {
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        if (tabDrag?.started) {
          finishTabDrag(false);
        }
        return;
      }
      const modifier = event.ctrlKey || event.metaKey;
      if (!modifier || event.altKey) {
        return;
      }
      if (tabsMenuOpen) {
        closeTabsMenu();
      }
      const key = event.key;
      const lower = key.toLowerCase();
      if (newDocMenuOpen && !(!event.shiftKey && lower === "n")) {
        closeNewDocumentMenu();
      }
      if (event.shiftKey && lower === "p") {
        const overlays = document.querySelectorAll(".uv-modal-backdrop");
        const onlyManager = overlays.length === 1 && overlays[0]?.classList.contains("uv-plugin-manager-backdrop");
        if (overlays.length === 0 || onlyManager) {
          event.preventDefault();
          pluginManager?.toggle();
        }
        return;
      }
      if (document.querySelector(".uv-modal-backdrop")) {
        return;
      }
      if (!event.shiftKey && lower === "n") {
        event.preventDefault();
        toggleNewDocumentMenu(newTabBtn);
        return;
      }
      if (!event.shiftKey && lower === "o") {
        event.preventDefault();
        void openFileDialog();
        return;
      }
      if (lower === "s") {
        event.preventDefault();
        void saveActive(event.shiftKey);
        return;
      }
      if (!event.shiftKey && lower === "w") {
        event.preventDefault();
        const tab = activeTab();
        if (tab) {
          void closeTab(tab.id);
        }
        return;
      }
      if (!event.shiftKey && lower === "p") {
        event.preventDefault();
        dispatchCommand("print");
        return;
      }
      if (!event.shiftKey && lower === "f") {
        event.preventDefault();
        dispatchCommand("find");
        return;
      }
      if (!event.shiftKey && lower === "g") {
        event.preventDefault();
        dispatchCommand("goto");
        return;
      }
      if (!event.shiftKey && lower === "z") {
        if (isShellEditableFocused()) {
          return;
        }
        event.preventDefault();
        dispatchCommand("undo");
        return;
      }
      if (event.shiftKey && lower === "z") {
        if (isShellEditableFocused()) {
          return;
        }
        event.preventDefault();
        dispatchCommand("redo");
        return;
      }
      if (!event.shiftKey && lower === "y") {
        if (isShellEditableFocused()) {
          return;
        }
        event.preventDefault();
        dispatchCommand("redo");
        return;
      }
      if (key === "+" || key === "=" || event.code === "NumpadAdd") {
        event.preventDefault();
        dispatchCommand("zoom-in");
        return;
      }
      if (key === "-" || key === "_" || event.code === "NumpadSubtract") {
        event.preventDefault();
        dispatchCommand("zoom-out");
        return;
      }
      if (key === "0" || event.code === "Digit0" || event.code === "Numpad0") {
        event.preventDefault();
        dispatchCommand("zoom-reset");
        return;
      }
      if (key === "Tab") {
        event.preventDefault();
        cycleTab(event.shiftKey ? -1 : 1);
      }
    });
  }
  function isShellEditableFocused() {
    const element = document.activeElement;
    if (!element) {
      return false;
    }
    const tag = element.tagName;
    const editable = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || element.isContentEditable;
    if (!editable) {
      return false;
    }
    return element.closest(".uv-tab-pane") === null;
  }
  function dispatchCommand(command) {
    const tab = activeTab();
    if (!tab || tab.mode !== "ready" || !tab.instance) {
      return;
    }
    const handler = tab.instance.onCommand;
    if (typeof handler !== "function") {
      return;
    }
    try {
      handler.call(tab.instance, command);
    } catch (error) {
      notify(
        `El plugin no pudo ejecutar el comando «${command}»: ${errorMessage(error)}`,
        "error"
      );
    }
  }
})();
