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
    const normalize = (value) => {
      const posix = value.replace(/\\/g, "/").replace(/\/+$/, "");
      return /^(?:[a-z]:|\/\/)/i.test(posix) ? posix.toLowerCase() : posix;
    };
    return normalize(a) === normalize(b);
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
    tgz: "archive",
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
    otf: "font",
    epub: "ebook",
    fb2: "ebook",
    cbz: "ebook"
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
    ebook: '<path d="M4.5 5.5A2.5 2.5 0 0 1 7 4h4.5v15H7a2.5 2.5 0 0 0-2.5 1.5z"/><path d="M19.5 5.5A2.5 2.5 0 0 0 17 4h-4.5v15H17a2.5 2.5 0 0 1 2.5 1.5z"/>',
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
    devices: svg(
      '<rect x="3" y="4.5" width="13" height="10" rx="1.6"/><path d="M6.5 18h6"/><rect x="14.5" y="9.5" width="6.5" height="10.5" rx="1.4" fill="var(--uv-surface, none)"/><circle cx="17.75" cy="17.5" r=".6" fill="currentColor" stroke="none"/>'
    ),
    split: svg(
      '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M12 4.5v15"/>'
    ),
    swap: svg(
      '<path d="M7 8h11l-3-3"/><path d="M17 16H6l3 3"/>'
    ),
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

  // src/tab-groups.ts
  var TAB_GROUP_COLORS = [
    { id: "grey", label: "Gris" },
    { id: "blue", label: "Azul" },
    { id: "red", label: "Rojo" },
    { id: "yellow", label: "Amarillo" },
    { id: "green", label: "Verde" },
    { id: "pink", label: "Rosa" },
    { id: "purple", label: "Morado" },
    { id: "cyan", label: "Cian" },
    { id: "orange", label: "Naranja" }
  ];
  var AUTO_COLOR_ORDER = [
    "blue",
    "red",
    "green",
    "yellow",
    "purple",
    "cyan",
    "pink",
    "orange",
    "grey"
  ];
  var nextGroupNumber = 1n;
  function isTabGroupColor(value) {
    return TAB_GROUP_COLORS.some(({ id }) => id === value);
  }
  function leastUsedColor(groups, excluded) {
    const counts = /* @__PURE__ */ new Map();
    for (const { color } of groups) {
      counts.set(color, (counts.get(color) ?? 0) + 1);
    }
    let best = "blue";
    let bestCount = Infinity;
    for (const color of AUTO_COLOR_ORDER) {
      if (color === excluded) continue;
      const count = counts.get(color) ?? 0;
      if (count === 0) return color;
      if (count < bestCount) {
        best = color;
        bestCount = count;
      }
    }
    return best;
  }
  function pickAutoGroupColor(groups) {
    return leastUsedColor(groups);
  }
  function createTabGroup(groups, options) {
    let id;
    do {
      id = `group-${nextGroupNumber++}`;
    } while (getGroupById(groups, id));
    const group = {
      id,
      title: options?.title ?? "",
      color: options?.color ?? pickAutoGroupColor(groups),
      collapsed: options?.collapsed ?? false
    };
    groups.push(group);
    return group;
  }
  function getGroupById(groups, groupId) {
    return groups.find(({ id }) => id === groupId) ?? null;
  }
  function getGroupTabs(tabs, groupId) {
    return tabs.filter((tab) => !tab.closed && tab.groupId === groupId);
  }
  function addTabToGroup(tabs, groups, tabId, groupId) {
    const tab = tabs.find((item) => !item.closed && item.id === tabId);
    if (!tab || tab.groupId === groupId || !getGroupById(groups, groupId)) return false;
    const lastMember = getGroupTabs(tabs, groupId).pop();
    const others = tabs.filter((item) => !item.closed && item !== tab);
    const index = lastMember ? others.indexOf(lastMember) + 1 : tabs.filter((item) => !item.closed).indexOf(tab);
    return moveTabWithGroups(tabs, groups, tabId, index, groupId);
  }
  function createGroupWithTab(tabs, groups, tabId, options) {
    const tab = tabs.find((item) => !item.closed && item.id === tabId);
    if (!tab) return null;
    const group = createTabGroup(groups, options);
    addTabToGroup(tabs, groups, tabId, group.id);
    return group;
  }
  function removeTabFromGroup(tabs, groups, tabId) {
    const tab = tabs.find((item) => !item.closed && item.id === tabId);
    if (!tab || tab.groupId == null) return false;
    tab.groupId = null;
    enforceGroupContiguity(tabs, groups);
    pruneEmptyGroups(tabs, groups);
    return true;
  }
  function ungroupTabs(tabs, groups, groupId) {
    const index = groups.findIndex(({ id }) => id === groupId);
    if (index === -1) return false;
    for (const tab of tabs) {
      if (tab.groupId === groupId) tab.groupId = null;
    }
    groups.splice(index, 1);
    return true;
  }
  function renameGroup(groups, groupId, title) {
    const group = getGroupById(groups, groupId);
    if (!group || group.title === title) return false;
    group.title = title;
    return true;
  }
  function setGroupColor(groups, groupId, color) {
    const group = getGroupById(groups, groupId);
    if (!group) return null;
    group.color = color ?? leastUsedColor(groups, group.color);
    return group.color;
  }
  function setGroupCollapsed(groups, groupId, collapsed) {
    const group = getGroupById(groups, groupId);
    if (!group || group.collapsed === collapsed) return false;
    group.collapsed = collapsed;
    return true;
  }
  function pruneEmptyGroups(tabs, groups) {
    const usedIds = new Set(tabs.filter((tab) => !tab.closed).map((tab) => tab.groupId));
    const remaining = groups.filter(({ id }) => usedIds.has(id));
    if (remaining.length === groups.length) return false;
    groups.splice(0, groups.length, ...remaining);
    return true;
  }
  function replaceOpenOrder(tabs, openTabs) {
    let index = 0;
    for (let slot = 0; slot < tabs.length; slot += 1) {
      if (!tabs[slot].closed) tabs[slot] = openTabs[index++];
    }
  }
  function enforceGroupContiguity(tabs, groups) {
    const blocks = new Map(groups.map(({ id }) => [id, []]));
    const openTabs = tabs.filter((tab) => !tab.closed);
    for (const tab of openTabs) {
      if (tab.groupId != null) blocks.get(tab.groupId)?.push(tab);
    }
    const emitted = /* @__PURE__ */ new Set();
    const reordered = openTabs.flatMap((tab) => {
      const id = tab.groupId;
      if (id == null) return [tab];
      const block = blocks.get(id);
      if (!block) return [tab];
      if (emitted.has(id)) return [];
      emitted.add(id);
      return block;
    });
    replaceOpenOrder(tabs, reordered);
  }
  function insertionIndex(tabs, groups, requested, groupId) {
    const index = Math.max(0, Math.min(Math.trunc(requested), tabs.length));
    const first = tabs.findIndex((tab) => groupId !== null && tab.groupId === groupId);
    if (first !== -1) {
      let end2 = first + 1;
      while (tabs[end2]?.groupId === groupId) end2 += 1;
      return Math.max(first, Math.min(index, end2));
    }
    const leftGroupId = tabs[index - 1]?.groupId;
    if (leftGroupId == null || tabs[index]?.groupId !== leftGroupId || !getGroupById(groups, leftGroupId)) {
      return index;
    }
    let start = index - 1;
    while (tabs[start - 1]?.groupId === leftGroupId) start -= 1;
    let end = index + 1;
    while (tabs[end]?.groupId === leftGroupId) end += 1;
    return index - start < end - index ? start : end;
  }
  function moveTabWithGroups(tabs, groups, tabId, targetOpenIndex, targetGroupId) {
    if (!Number.isFinite(targetOpenIndex) || targetGroupId !== null && !getGroupById(groups, targetGroupId)) return false;
    const openTabs = tabs.filter((tab2) => !tab2.closed);
    const sourceIndex = openTabs.findIndex(({ id }) => id === tabId);
    if (sourceIndex === -1) return false;
    const [tab] = openTabs.splice(sourceIndex, 1);
    const index = insertionIndex(openTabs, groups, targetOpenIndex, targetGroupId);
    if (sourceIndex === index && (tab.groupId ?? null) === targetGroupId) return false;
    tab.groupId = targetGroupId;
    openTabs.splice(index, 0, tab);
    replaceOpenOrder(tabs, openTabs);
    pruneEmptyGroups(tabs, groups);
    return true;
  }
  function moveGroupBlock(tabs, groups, groupId, targetOpenIndex) {
    if (!Number.isFinite(targetOpenIndex) || !getGroupById(groups, groupId)) return false;
    const block = getGroupTabs(tabs, groupId);
    if (block.length === 0) return false;
    const openTabs = tabs.filter((tab) => !tab.closed);
    const reordered = openTabs.filter((tab) => tab.groupId !== groupId);
    const index = insertionIndex(reordered, groups, targetOpenIndex, null);
    reordered.splice(index, 0, ...block);
    if (openTabs.every((tab, position) => tab === reordered[position])) return false;
    replaceOpenOrder(tabs, reordered);
    return true;
  }
  function serializeTabGroups(tabs, groups) {
    const validIds = new Set(groups.map(({ id }) => id));
    const entries = [];
    for (const { closed, groupId, filePath } of tabs) {
      if (!closed && groupId != null && validIds.has(groupId)) entries.push([filePath, groupId]);
    }
    const usedIds = new Set(entries.map(([, id]) => id));
    return {
      tabGroups: groups.filter(({ id }) => usedIds.has(id)).map((group) => ({ ...group })),
      tabGroupMap: Object.fromEntries(entries)
    };
  }
  function restoreTabGroups(tabs, savedGroups, savedMap, samePathFn) {
    const groups = (savedGroups ?? []).map((group) => ({ ...group }));
    const groupIds = new Set(groups.map(({ id }) => id));
    for (const id of groupIds) {
      const match = /^group-(\d+)$/.exec(id);
      if (match) {
        const restoredNumber = BigInt(match[1]);
        if (restoredNumber >= nextGroupNumber) nextGroupNumber = restoredNumber + 1n;
      }
    }
    const entries = Object.entries(savedMap ?? {}).filter(([, id]) => groupIds.has(id));
    for (const tab of tabs) {
      const entry = tab.closed ? void 0 : entries.find(([path]) => samePathFn(tab.filePath, path));
      tab.groupId = entry?.[1] ?? null;
    }
    enforceGroupContiguity(tabs, groups);
    pruneEmptyGroups(tabs, groups);
    return groups;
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
  async function invokeBytes(command, body, headers) {
    const api = window.__TAURI__?.core?.invoke;
    if (typeof api !== "function") {
      throw new Error("La API de escritorio de Tauri no está disponible.");
    }
    return headers ? api(command, body, { headers }) : api(command, body);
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
    const rawKind = asString(manifestRecord.kind, "viewer");
    const manifest = {
      apiVersion: asString(
        manifestRecord.apiVersion,
        asString(manifestRecord.api_version, "1.0")
      ),
      id: asString(manifestRecord.id),
      kind: rawKind === "extension" ? "extension" : "viewer",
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
    const rawGroups = record.tabGroups ?? record.tab_groups;
    const tabGroups = [];
    if (Array.isArray(rawGroups)) {
      for (const group of rawGroups) {
        if (!isRecord(group) || typeof group.id !== "string" || group.id.length === 0) continue;
        tabGroups.push({
          id: group.id,
          title: asString(group.title),
          color: isTabGroupColor(group.color) ? group.color : "blue",
          collapsed: group.collapsed === true
        });
      }
    }
    const rawMap = record.tabGroupMap ?? record.tab_group_map;
    const tabGroupMap = isRecord(rawMap) ? Object.fromEntries(
      Object.entries(rawMap).filter((entry) => typeof entry[1] === "string")
    ) : {};
    return {
      theme,
      recentFiles: asStringArray(record.recentFiles ?? record.recent_files),
      lastTabs: asStringArray(record.lastTabs ?? record.last_tabs),
      tabGroups,
      tabGroupMap
    };
  }

  // src/plugin-loader.ts
  var hostIsWindows = typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);
  var hostIsLinux = typeof navigator !== "undefined" && /Linux/i.test(navigator.userAgent) && !/Android/i.test(navigator.userAgent);
  function isLinuxHost() {
    return hostIsLinux;
  }
  function setHostPlatform(os) {
    const value = typeof os === "string" ? os.trim().toLowerCase() : "";
    if (value === "windows" || value === "linux" || value === "macos") {
      hostIsWindows = value === "windows";
      hostIsLinux = value === "linux";
    }
  }
  function pluginAssetUrl(pluginId, relPath) {
    const encodedId = encodeURIComponent(pluginId);
    const clean = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
    const encodedPath = clean.split("/").filter((segment) => segment.length > 0).map((segment) => encodeURIComponent(segment)).join("/");
    const suffix = encodedPath ? `/${encodedPath}` : "/";
    return hostIsWindows ? `http://uvplugin.localhost/${encodedId}${suffix}` : `uvplugin://localhost/${encodedId}${suffix}`;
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
      this.nativePdf = options.nativePdf;
      this.archive = options.archive;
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
    officeFonts(families) {
      return this.options.officeFonts(families);
    }
    wordLayout(bytes, prefix) {
      return this.options.wordLayout(bytes, prefix);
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
    pickFolder(title) {
      return this.options.pickFolder ? this.options.pickFolder(title) : Promise.resolve(null);
    }
    openFile(path, options) {
      return this.options.openFile ? this.options.openFile(path, options) : Promise.resolve();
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
    backend: "motor nativo",
    share: "compartir en red local"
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
      const extensions = manifest.extensions.length ? manifest.extensions.map((extension) => `<span class="uv-chip">.${escapeHtml(extension)}</span>`).join("") : manifest.kind === "extension" ? '<span class="uv-chip">Extensión del shell</span>' : '<span class="uv-pm-noext">Sin extensiones declaradas</span>';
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

  // src/qr.ts
  var VERSIONS_M = [
    { version: 1, totalCodewords: 26, ecPerBlock: 10, blocksGroup1: 1, dataGroup1: 16, blocksGroup2: 0, dataGroup2: 0, alignment: [] },
    { version: 2, totalCodewords: 44, ecPerBlock: 16, blocksGroup1: 1, dataGroup1: 28, blocksGroup2: 0, dataGroup2: 0, alignment: [6, 18] },
    { version: 3, totalCodewords: 70, ecPerBlock: 26, blocksGroup1: 1, dataGroup1: 44, blocksGroup2: 0, dataGroup2: 0, alignment: [6, 22] },
    { version: 4, totalCodewords: 100, ecPerBlock: 18, blocksGroup1: 2, dataGroup1: 32, blocksGroup2: 0, dataGroup2: 0, alignment: [6, 26] },
    { version: 5, totalCodewords: 134, ecPerBlock: 24, blocksGroup1: 2, dataGroup1: 43, blocksGroup2: 0, dataGroup2: 0, alignment: [6, 30] },
    { version: 6, totalCodewords: 172, ecPerBlock: 16, blocksGroup1: 4, dataGroup1: 27, blocksGroup2: 0, dataGroup2: 0, alignment: [6, 34] },
    { version: 7, totalCodewords: 196, ecPerBlock: 18, blocksGroup1: 4, dataGroup1: 31, blocksGroup2: 0, dataGroup2: 0, alignment: [6, 22, 38] },
    { version: 8, totalCodewords: 242, ecPerBlock: 22, blocksGroup1: 2, dataGroup1: 38, blocksGroup2: 2, dataGroup2: 39, alignment: [6, 24, 42] },
    { version: 9, totalCodewords: 292, ecPerBlock: 22, blocksGroup1: 3, dataGroup1: 36, blocksGroup2: 2, dataGroup2: 37, alignment: [6, 26, 46] },
    { version: 10, totalCodewords: 346, ecPerBlock: 26, blocksGroup1: 4, dataGroup1: 43, blocksGroup2: 1, dataGroup2: 44, alignment: [6, 28, 50] }
  ];
  var GF_EXP = new Uint8Array(512);
  var GF_LOG = new Uint8Array(256);
  (() => {
    let x = 1;
    for (let i = 0; i < 255; i += 1) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 256) {
        x ^= 285;
      }
    }
    for (let i = 255; i < 512; i += 1) {
      GF_EXP[i] = GF_EXP[i - 255];
    }
  })();
  function gfMul(a, b) {
    if (a === 0 || b === 0) {
      return 0;
    }
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }
  function rsGeneratorPoly(degree) {
    let poly = new Uint8Array([1]);
    for (let i = 0; i < degree; i += 1) {
      const next = new Uint8Array(poly.length + 1);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j += 1) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }
  function rsComputeEc(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const rem = new Uint8Array(ecCount);
    for (let i = 0; i < data.length; i += 1) {
      const factor = data[i] ^ rem[0];
      rem.copyWithin(0, 1);
      rem[ecCount - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecCount; j += 1) {
          rem[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return rem;
  }
  function pushBits(bits, value, count) {
    for (let i = count - 1; i >= 0; i -= 1) {
      bits.push(value >>> i & 1);
    }
  }
  function pickVersion(byteLength) {
    for (const spec of VERSIONS_M) {
      const capacity = spec.blocksGroup1 * spec.dataGroup1 + spec.blocksGroup2 * spec.dataGroup2;
      const countBits = spec.version <= 9 ? 8 : 16;
      const totalBits = 4 + countBits + byteLength * 8;
      if (totalBits <= capacity * 8) {
        return spec;
      }
    }
    throw new Error("Contenido demasiado largo para el código QR.");
  }
  function encodeDataCodewords(bytes, spec) {
    const capacity = spec.blocksGroup1 * spec.dataGroup1 + spec.blocksGroup2 * spec.dataGroup2;
    const bits = [];
    pushBits(bits, 4, 4);
    pushBits(bits, bytes.length, spec.version <= 9 ? 8 : 16);
    for (let i = 0; i < bytes.length; i += 1) {
      pushBits(bits, bytes[i], 8);
    }
    const maxBits = capacity * 8;
    const terminator = Math.min(4, maxBits - bits.length);
    for (let i = 0; i < terminator; i += 1) {
      bits.push(0);
    }
    while (bits.length % 8 !== 0) {
      bits.push(0);
    }
    const codewords = new Uint8Array(capacity);
    let byteIndex = 0;
    for (let i = 0; i < bits.length; i += 8) {
      let val = 0;
      for (let b = 0; b < 8; b += 1) {
        val = val << 1 | bits[i + b];
      }
      codewords[byteIndex++] = val;
    }
    const pads = [236, 17];
    let p = 0;
    while (byteIndex < capacity) {
      codewords[byteIndex++] = pads[p++ & 1];
    }
    return codewords;
  }
  function interleaveCodewords(data, spec) {
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let i = 0; i < spec.blocksGroup1; i += 1) {
      const slice = data.subarray(offset, offset + spec.dataGroup1);
      offset += spec.dataGroup1;
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
    }
    for (let i = 0; i < spec.blocksGroup2; i += 1) {
      const slice = data.subarray(offset, offset + spec.dataGroup2);
      offset += spec.dataGroup2;
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
    }
    const maxDataLen = Math.max(spec.dataGroup1, spec.dataGroup2);
    const out = new Uint8Array(spec.totalCodewords);
    let k = 0;
    for (let i = 0; i < maxDataLen; i += 1) {
      for (const block of dataBlocks) {
        if (i < block.length) {
          out[k++] = block[i];
        }
      }
    }
    for (let i = 0; i < spec.ecPerBlock; i += 1) {
      for (const ec of ecBlocks) {
        out[k++] = ec[i];
      }
    }
    return out;
  }
  function formatBitsM(mask) {
    const data = 0 << 3 | mask & 7;
    let rem = data << 10;
    const poly = 1335;
    for (let i = 14; i >= 10; i -= 1) {
      if (rem >>> i & 1) {
        rem ^= poly << i - 10;
      }
    }
    return (data << 10 | rem) ^ 21522;
  }
  function versionBits(version) {
    let rem = version << 12;
    const poly = 7973;
    for (let i = 17; i >= 12; i -= 1) {
      if (rem >>> i & 1) {
        rem ^= poly << i - 12;
      }
    }
    return version << 12 | rem;
  }
  function maskCondition(mask, r, c) {
    switch (mask) {
      case 0:
        return (r + c) % 2 === 0;
      case 1:
        return r % 2 === 0;
      case 2:
        return c % 3 === 0;
      case 3:
        return (r + c) % 3 === 0;
      case 4:
        return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5:
        return r * c % 2 + r * c % 3 === 0;
      case 6:
        return (r * c % 2 + r * c % 3) % 2 === 0;
      default:
        return ((r + c) % 2 + r * c % 3) % 2 === 0;
    }
  }
  function encodeQrMatrix(text) {
    const bytes = new TextEncoder().encode(text);
    const spec = pickVersion(bytes.length);
    const size = spec.version * 4 + 17;
    const codewords = interleaveCodewords(encodeDataCodewords(bytes, spec), spec);
    const modules = Array.from({ length: size }, () => Array(size).fill(false));
    const isFunc = Array.from({ length: size }, () => Array(size).fill(false));
    const setFunc = (r, c, dark) => {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        modules[r][c] = dark;
        isFunc[r][c] = true;
      }
    };
    const drawFinder = (top, left) => {
      for (let dr = -1; dr <= 7; dr += 1) {
        for (let dc = -1; dc <= 7; dc += 1) {
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFunc(top + dr, left + dc, inOuter && (onBorder || inCenter));
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);
    for (const r of spec.alignment) {
      for (const c of spec.alignment) {
        if (isFunc[r][c]) {
          continue;
        }
        for (let dr = -2; dr <= 2; dr += 1) {
          for (let dc = -2; dc <= 2; dc += 1) {
            const dist = Math.max(Math.abs(dr), Math.abs(dc));
            setFunc(r + dr, c + dc, dist !== 1);
          }
        }
      }
    }
    for (let i = 8; i < size - 8; i += 1) {
      if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
      if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
    }
    for (let i = 0; i <= 8; i += 1) {
      if (!isFunc[8][i]) setFunc(8, i, false);
      if (!isFunc[i][8]) setFunc(i, 8, false);
    }
    for (let i = size - 8; i < size; i += 1) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
    setFunc(size - 8, 8, true);
    if (spec.version >= 7) {
      const vbits = versionBits(spec.version);
      for (let i = 0; i < 18; i += 1) {
        const bit = (vbits >>> i & 1) === 1;
        const a = Math.floor(i / 3);
        const b = size - 11 + i % 3;
        setFunc(a, b, bit);
        setFunc(b, a, bit);
      }
    }
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) {
        right = 5;
      }
      const upward = (right + 1 & 2) === 0;
      for (let vert = 0; vert < size; vert += 1) {
        const r = upward ? size - 1 - vert : vert;
        for (let j = 0; j < 2; j += 1) {
          const c = right - j;
          if (!isFunc[r][c]) {
            let dark = false;
            if (bitIdx < totalBits) {
              dark = (codewords[bitIdx >>> 3] >>> 7 - (bitIdx & 7) & 1) === 1;
              bitIdx += 1;
            }
            modules[r][c] = dark;
          }
        }
      }
    }
    let bestMask = 0;
    let bestPenalty = Number.POSITIVE_INFINITY;
    for (let mask = 0; mask < 8; mask += 1) {
      const penalty = evaluateMask(modules, isFunc, mask);
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        bestMask = mask;
      }
    }
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (!isFunc[r][c] && maskCondition(bestMask, r, c)) {
          modules[r][c] = !modules[r][c];
        }
      }
    }
    const fbits = formatBitsM(bestMask);
    const fbit = (pos) => (fbits >>> pos & 1) === 1;
    for (let i = 0; i <= 5; i += 1) setFunc(8, i, fbit(14 - i));
    setFunc(8, 7, fbit(8));
    setFunc(8, 8, fbit(7));
    setFunc(7, 8, fbit(6));
    for (let i = 0; i <= 5; i += 1) setFunc(5 - i, 8, fbit(5 - i));
    for (let i = 0; i <= 6; i += 1) setFunc(size - 1 - i, 8, fbit(14 - i));
    for (let i = 0; i <= 7; i += 1) setFunc(8, size - 8 + i, fbit(7 - i));
    setFunc(size - 8, 8, true);
    return modules;
  }
  function evaluateMask(modules, isFunc, mask) {
    const size = modules.length;
    const cell = (r, c) => isFunc[r][c] ? modules[r][c] : modules[r][c] !== maskCondition(mask, r, c);
    let penalty = 0;
    let darkCount = 0;
    for (let r = 0; r < size; r += 1) {
      let runColor = cell(r, 0);
      let runLen = 1;
      if (runColor) darkCount += 1;
      for (let c = 1; c < size; c += 1) {
        const cur = cell(r, c);
        if (cur) darkCount += 1;
        if (cur === runColor) {
          runLen += 1;
          if (runLen === 5) penalty += 3;
          else if (runLen > 5) penalty += 1;
        } else {
          runColor = cur;
          runLen = 1;
        }
      }
    }
    for (let c = 0; c < size; c += 1) {
      let runColor = cell(0, c);
      let runLen = 1;
      for (let r = 1; r < size; r += 1) {
        const cur = cell(r, c);
        if (cur === runColor) {
          runLen += 1;
          if (runLen === 5) penalty += 3;
          else if (runLen > 5) penalty += 1;
        } else {
          runColor = cur;
          runLen = 1;
        }
      }
    }
    for (let r = 0; r < size - 1; r += 1) {
      for (let c = 0; c < size - 1; c += 1) {
        const v = cell(r, c);
        if (v === cell(r, c + 1) && v === cell(r + 1, c) && v === cell(r + 1, c + 1)) {
          penalty += 3;
        }
      }
    }
    const ratio = Math.abs(darkCount * 100 / (size * size) - 50);
    penalty += Math.floor(ratio / 5) * 10;
    return penalty;
  }
  function renderQrSvg(text, label = "Código QR") {
    const matrix = encodeQrMatrix(text);
    const size = matrix.length;
    const quiet = 4;
    const dim = size + quiet * 2;
    const paths = [];
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (matrix[r][c]) {
          paths.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
        }
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" role="img" aria-label="${label}" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="#ffffff"/><path d="${paths.join("")}" fill="#111318"/></svg>`;
  }

  // src/share-ui.ts
  function renderNoteText(text) {
    return text.split(/(https?:\/\/[^\s<>"']+)/gi).map(
      (part, index) => index % 2 === 0 ? escapeHtml(part) : `<a href="${escapeAttr(part)}" target="_blank" rel="noopener noreferrer">${escapeHtml(part)}</a>`
    ).join("");
  }
  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) {
      return "0 B";
    }
    const units = ["B", "KB", "MB", "GB"];
    let idx = 0;
    let value = bytes;
    while (value >= 1024 && idx < units.length - 1) {
      value /= 1024;
      idx += 1;
    }
    return `${value.toFixed(value < 10 && idx > 0 ? 1 : 0)} ${units[idx]}`;
  }
  var ShareDevicesUI = class {
    constructor(root, host) {
      this.overlay = null;
      this.mode = "devices";
      this.status = null;
      this.quickQr = null;
      this.busy = false;
      this.notes = [];
      this.notesRevision = 0;
      this.noteDraft = "";
      this.noteDeviceId = "";
      this.sendingNote = false;
      this.previouslyFocused = null;
      this.handleKeyDown = (event) => {
        if (!this.overlay) {
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          this.close();
        }
      };
      this.handleClick = (event) => {
        const target = event.target;
        const link = target?.closest("a[href]");
        if (link) {
          const href = link.getAttribute("href") ?? "";
          if (/^(?:https?:|mailto:)/i.test(href)) {
            event.preventDefault();
            void this.openExternal(href);
            return;
          }
        }
        const button = target?.closest("[data-action]");
        if (!button || this.busy) {
          return;
        }
        const action = button.dataset.action;
        if (action === "close") {
          this.close();
          return;
        }
        if (action === "start-pair") {
          void this.runAction(() => this.host.startPairing());
          return;
        }
        if (action === "stop-server") {
          void this.runAction(() => this.host.stopServer());
          return;
        }
        if (action === "copy-url") {
          const url = button.dataset.url;
          if (url) {
            void navigator.clipboard?.writeText(url).then(
              () => this.host.notify("Enlace copiado al portapapeles.", "success"),
              () => this.host.notify("No se pudo copiar el enlace.", "warning")
            );
          }
          return;
        }
        if (action === "copy-note") {
          const note = this.notes.find(({ id }) => id === button.dataset.noteId);
          if (note) void this.copyNote(note.text);
          return;
        }
        if (action === "rename-device") {
          const id = button.dataset.deviceId;
          const current = button.dataset.deviceName ?? "";
          if (!id) {
            return;
          }
          const next = window.prompt("Nuevo nombre del dispositivo:", current);
          if (next && next.trim() && next.trim() !== current) {
            void this.runAction(() => this.host.renameDevice(id, next.trim()));
          }
          return;
        }
        if (action === "remove-device") {
          const id = button.dataset.deviceId;
          if (id) {
            void this.runAction(() => this.host.removeDevice(id));
          }
        }
      };
      this.handleNoteSubmit = (event) => {
        if (!(event.target instanceof HTMLFormElement) || !event.target.matches(".uv-share-note-form")) {
          return;
        }
        event.preventDefault();
        if (!this.busy && !this.sendingNote && this.noteDraft.trim()) {
          void this.sendNote(this.noteDraft, this.noteDeviceId || null);
        }
      };
      this.root = root;
      this.host = host;
      document.addEventListener("keydown", this.handleKeyDown, true);
    }
    isOpen() {
      return this.overlay !== null;
    }
    async openDevices(startPair = false) {
      this.mode = "devices";
      this.quickQr = null;
      this.ensureOverlay();
      this.busy = true;
      this.render();
      const notesRevision = this.notesRevision;
      const notesRequest = this.host.getNotes().then(
        (notes) => {
          if (notesRevision === this.notesRevision) this.refreshNotes(notes);
        },
        (error) => this.host.notify(`No se pudieron consultar las notas: ${String(error)}`, "error")
      );
      try {
        this.status = startPair ? await this.host.startPairing() : await this.host.getStatus();
      } catch (error) {
        this.host.notify(`No se pudo consultar dispositivos: ${String(error)}`, "error");
      } finally {
        this.busy = false;
        this.render();
      }
      await notesRequest;
    }
    openQuickQr(info) {
      this.mode = "quick-qr";
      this.quickQr = info;
      this.ensureOverlay();
      this.render();
    }
    refresh(status) {
      this.status = status;
      if (this.overlay && this.mode === "devices") {
        this.render();
      }
    }
    refreshNotes(notes) {
      this.notes = notes;
      this.notesRevision += 1;
      this.renderNotes();
    }
    close() {
      if (!this.overlay) {
        return;
      }
      this.overlay.remove();
      this.overlay = null;
      this.previouslyFocused?.focus();
      this.previouslyFocused = null;
    }
    ensureOverlay() {
      if (this.overlay) {
        return;
      }
      this.previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const overlay = document.createElement("div");
      overlay.className = "uv-modal-backdrop uv-share-backdrop";
      overlay.addEventListener("click", (event) => {
        if (event.target === overlay) {
          this.close();
        }
      });
      overlay.addEventListener("click", this.handleClick);
      overlay.addEventListener("submit", this.handleNoteSubmit);
      overlay.addEventListener("input", (event) => {
        if (event.target instanceof HTMLTextAreaElement && event.target.id === "uv-share-note-input") {
          this.noteDraft = event.target.value;
        }
      });
      overlay.addEventListener("change", (event) => {
        if (event.target instanceof HTMLSelectElement && event.target.id === "uv-share-note-device") {
          this.noteDeviceId = event.target.value;
        }
      });
      this.root.appendChild(overlay);
      this.overlay = overlay;
    }
    async sendNote(text, deviceId) {
      this.sendingNote = true;
      this.updateNoteForm();
      try {
        const note = await this.host.sendNote(text, deviceId);
        if (this.noteDraft === text) {
          this.noteDraft = "";
          const input = this.overlay?.querySelector("#uv-share-note-input");
          if (input) input.value = "";
        }
        this.refreshNotes([note, ...this.notes.filter(({ id }) => id !== note.id)].slice(0, 30));
        this.host.notify("Texto enviado.", "success");
      } catch (error) {
        this.host.notify(`No se pudo enviar el texto: ${String(error)}`, "error");
      } finally {
        this.sendingNote = false;
        this.updateNoteForm();
      }
    }
    updateNoteForm() {
      const button = this.overlay?.querySelector('.uv-share-note-form button[type="submit"]');
      if (button) {
        button.disabled = this.busy || this.sendingNote;
        button.textContent = this.sendingNote ? "Enviando…" : "Enviar";
      }
    }
    async copyNote(text) {
      try {
        await navigator.clipboard.writeText(text);
        this.host.notify("Texto copiado al portapapeles.", "success");
      } catch {
        this.host.notify("No se pudo copiar el texto.", "warning");
      }
    }
    async openExternal(url) {
      try {
        await this.host.openExternal(url);
      } catch (error) {
        this.host.notify(`No se pudo abrir el enlace: ${String(error)}`, "error");
      }
    }
    renderNotes() {
      const list = this.overlay?.querySelector(".uv-share-notes-list");
      if (!list) return;
      const devices = this.status?.devices ?? [];
      list.innerHTML = this.notes.length ? this.notes.map((note) => {
        const target = note.deviceId ? devices.find(({ id }) => id === note.deviceId)?.name ?? "Dispositivo desvinculado" : "Todos los dispositivos";
        const direction = note.direction === "pc-to-device" ? `Enviado a ${target}` : `Recibido de ${note.fromDevice}`;
        const date = new Date(note.createdAtMs).toLocaleString();
        return `
            <article class="uv-share-note-item">
              <div class="uv-share-note-meta">${escapeHtml(direction)} · ${escapeHtml(date)}</div>
              <div class="uv-share-note-text">${renderNoteText(note.text)}</div>
              <div class="uv-share-note-actions">
                <button type="button" class="uv-btn-sm" data-action="copy-note" data-note-id="${escapeAttr(note.id)}">Copiar</button>
              </div>
            </article>`;
      }).join("") : '<p class="uv-share-empty">Aún no hay textos ni enlaces compartidos.</p>';
    }
    async runAction(task) {
      this.busy = true;
      this.render();
      try {
        this.status = await task();
      } catch (error) {
        this.host.notify(`Error: ${String(error)}`, "error");
      } finally {
        this.busy = false;
        this.render();
      }
    }
    render() {
      if (!this.overlay) {
        return;
      }
      if (this.mode === "quick-qr" && this.quickQr) {
        const qrSvg = renderQrSvg(this.quickQr.url, `QR rápido para ${this.quickQr.fileName}`);
        this.overlay.innerHTML = `
        <div class="uv-modal uv-share-modal uv-share-quick-modal" role="dialog" aria-modal="true" aria-labelledby="uv-share-title">
          <header class="uv-modal-header">
            <div class="uv-modal-heading">
              <div class="uv-modal-icon">${icons.devices}</div>
              <div class="uv-modal-heading-text">
                <h2 class="uv-modal-title" id="uv-share-title">Compartir por QR rápido</h2>
                <p class="uv-modal-subtitle">${escapeHtml(this.quickQr.fileName)} · ${escapeHtml(formatBytes(this.quickQr.fileSize))}</p>
              </div>
            </div>
            <button type="button" class="uv-modal-close" data-action="close" title="Cerrar (Esc)" aria-label="Cerrar">${icons.close}</button>
          </header>
          <div class="uv-share-body uv-share-quick-body">
            <div class="uv-share-qr-box">${qrSvg}</div>
            <p class="uv-share-hint">Escanea este código con la cámara de cualquier móvil o tablet conectado a tu misma Wi-Fi para descargar el archivo al instante (válido 10 minutos).</p>
            <div class="uv-share-url-row">
              <code class="uv-share-url">${escapeHtml(this.quickQr.url)}</code>
              <button type="button" class="uv-btn-sm" data-action="copy-url" data-url="${escapeAttr(this.quickQr.url)}">Copiar</button>
            </div>
          </div>
          <footer class="uv-modal-footer">
            <span>Transferencia directa por red local (sin nube).</span>
            <span class="uv-modal-footer-hint"><kbd class="uv-kbd">Esc</kbd> para cerrar</span>
          </footer>
        </div>`;
        return;
      }
      const st = this.status;
      const running = st?.running === true;
      const devices = st?.devices ?? [];
      const pairUrl = st?.pairUrl ?? null;
      const focused = document.activeElement;
      const focusedNoteField = this.overlay.contains(focused) && (focused?.id === "uv-share-note-input" || focused?.id === "uv-share-note-device") ? focused : null;
      if (st && !devices.some(({ id }) => id === this.noteDeviceId)) this.noteDeviceId = "";
      const qrSection = pairUrl ? `
        <div class="uv-share-qr-panel">
          <div class="uv-share-qr-box">${renderQrSvg(pairUrl, "Código QR de emparejamiento")}</div>
          <div class="uv-share-qr-info">
            <h3>Escanea para emparejar</h3>
            <p>Apunta con la cámara de tu móvil, tablet u otro PC en la misma Wi-Fi. No hace falta instalar ninguna app.</p>
            <div class="uv-share-url-row">
              <code class="uv-share-url">${escapeHtml(pairUrl)}</code>
              <button type="button" class="uv-btn-sm" data-action="copy-url" data-url="${escapeAttr(pairUrl)}">Copiar</button>
            </div>
            <div class="uv-share-qr-actions">
              <button type="button" class="uv-btn-sm" data-action="start-pair" ${this.busy ? "disabled" : ""}>Generar nuevo QR</button>
            </div>
          </div>
        </div>` : `
        <div class="uv-share-pair-cta">
          <div>
            <h3>Emparejar un dispositivo nuevo</h3>
            <p>El servidor local se activa al emparejar un dispositivo o enviar un archivo o texto.</p>
          </div>
          <button type="button" class="uv-btn uv-btn-primary" data-action="start-pair" ${this.busy ? "disabled" : ""}>
            Mostrar código QR
          </button>
        </div>`;
      const devicesHtml = devices.length === 0 ? `<div class="uv-share-empty">No hay dispositivos emparejados todavía. Pulsa <strong>Mostrar código QR</strong> y escanéalo desde tu móvil o tablet.</div>` : devices.map(
        (dev) => `
                <div class="uv-share-device">
                  <span class="uv-share-device-dot${dev.online ? " online" : ""}" title="${dev.online ? "Conectado ahora" : "Desconectado"}"></span>
                  <div class="uv-share-device-info">
                    <div class="uv-share-device-name">${escapeHtml(dev.name)}</div>
                    <div class="uv-share-device-state">${dev.online ? "En línea · listo para recibir" : "Emparejado · recibirá al abrir el enlace"}</div>
                  </div>
                  <div class="uv-share-device-actions">
                    <button type="button" class="uv-btn-sm" data-action="rename-device" data-device-id="${escapeAttr(dev.id)}" data-device-name="${escapeAttr(dev.name)}">Renombrar</button>
                    <button type="button" class="uv-btn-sm uv-btn-danger" data-action="remove-device" data-device-id="${escapeAttr(dev.id)}">Desvincular</button>
                  </div>
                </div>`
      ).join("");
      this.overlay.innerHTML = `
      <div class="uv-modal uv-share-modal" role="dialog" aria-modal="true" aria-labelledby="uv-share-title">
        <header class="uv-modal-header">
          <div class="uv-modal-heading">
            <div class="uv-modal-icon">${icons.devices}</div>
            <div class="uv-modal-heading-text">
              <h2 class="uv-modal-title" id="uv-share-title">Dispositivos emparejados</h2>
              <p class="uv-modal-subtitle">Comparte documentos, texto y enlaces por Wi-Fi local.</p>
            </div>
          </div>
          <button type="button" class="uv-modal-close" data-action="close" title="Cerrar (Esc)" aria-label="Cerrar">${icons.close}</button>
        </header>

        <div class="uv-share-server-bar">
          <span class="uv-share-server-status">
            <span class="uv-share-device-dot${running ? " online" : ""}"></span>
            ${running && st?.baseUrl ? `Servidor local activo en <code>${escapeHtml(st.baseUrl)}</code>` : "Servidor apagado · 0 puertos abiertos (se activa bajo demanda)"}
          </span>
          ${running ? `<button type="button" class="uv-btn-sm" data-action="stop-server" ${this.busy ? "disabled" : ""}>Detener servidor</button>` : ""}
        </div>

        <div class="uv-share-body">
          ${qrSection}
          <section class="uv-share-devices-section">
            <h3 class="uv-share-section-title">Dispositivos (${devices.length})</h3>
            <div class="uv-share-devices-list">${devicesHtml}</div>
          </section>
          <section class="uv-share-notes-section" aria-labelledby="uv-share-notes-title">
            <h3 class="uv-share-section-title" id="uv-share-notes-title">Texto y enlaces rápidos</h3>
            <form class="uv-share-note-form">
              <textarea class="uv-share-note-input" id="uv-share-note-input" aria-label="Texto o enlace"
                placeholder="Escribe o pega texto" rows="3" maxlength="65536" required></textarea>
              <div class="uv-share-note-controls">
                <select id="uv-share-note-device" aria-label="Dispositivo de destino">
                  <option value="">Todos los dispositivos</option>
                  ${devices.map(({ id, name }) => `<option value="${escapeAttr(id)}">${escapeHtml(name)}</option>`).join("")}
                </select>
                <button type="submit" class="uv-btn uv-btn-primary">Enviar</button>
              </div>
            </form>
            <div class="uv-share-notes-list"></div>
          </section>
        </div>

        <footer class="uv-modal-footer">
          <span>Haz clic derecho en una pestaña → <strong>Enviar a…</strong></span>
          <span class="uv-modal-footer-hint"><kbd class="uv-kbd">Esc</kbd> para cerrar</span>
        </footer>
      </div>`;
      const input = this.overlay.querySelector("#uv-share-note-input");
      const select = this.overlay.querySelector("#uv-share-note-device");
      input.value = this.noteDraft;
      select.value = this.noteDeviceId;
      if (focusedNoteField instanceof HTMLTextAreaElement) {
        input.focus();
        input.setSelectionRange(focusedNoteField.selectionStart, focusedNoteField.selectionEnd);
      } else if (focusedNoteField) {
        select.focus();
      }
      this.updateNoteForm();
      this.renderNotes();
    }
  };

  // src/command-palette.ts
  var KIND_ORDER = {
    tab: 0,
    group: 1,
    recent: 2,
    action: 3
  };
  var SECTION_LABELS = {
    tab: "Pestañas",
    group: "Grupos",
    recent: "Recientes",
    action: "Acciones"
  };
  var paletteSequence = 0;
  var SEARCH_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.4 15.4 4.1 4.1"/></svg>';
  function normalizeSearchText(text) {
    return String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  }
  function normalizeForScore(text) {
    return normalizeSearchText(text).replace(/[^a-z0-9]+/g, " ").trim();
  }
  function scoreOne(query, candidate) {
    if (!query) {
      return 1;
    }
    if (!candidate) {
      return 0;
    }
    if (candidate === query) {
      return 1e3;
    }
    if (candidate.startsWith(query)) {
      return 800;
    }
    const words = candidate.split(" ");
    if (words.some((word) => word.startsWith(query))) {
      return 600;
    }
    if (candidate.includes(query)) {
      return 400;
    }
    let queryIndex = 0;
    let first = -1;
    let last = -1;
    let gaps = 0;
    for (let index = 0; index < candidate.length && queryIndex < query.length; index += 1) {
      if (candidate[index] !== query[queryIndex]) {
        continue;
      }
      if (queryIndex === 0) {
        first = index;
      } else if (index > last + 1) {
        gaps += 1;
      }
      last = index;
      queryIndex += 1;
    }
    if (queryIndex < query.length) {
      return 0;
    }
    const span = Math.max(1, last - first + 1);
    const density = query.length / span;
    const score = 100 + Math.round(density * 100) - Math.min(40, first) - Math.min(50, gaps * 5);
    return Math.max(1, Math.min(300, score));
  }
  function scorePaletteMatch(query, candidate, secondary) {
    const raw = String(query ?? "").trim();
    const actionMode = raw.startsWith(">");
    const effective = actionMode ? raw.slice(1).trim() : raw;
    const normalizedQuery = normalizeForScore(effective);
    if (!normalizedQuery) {
      return 1;
    }
    const primary = scoreOne(normalizedQuery, normalizeForScore(candidate));
    const secondaryText = normalizeForScore(secondary ?? "");
    let secondaryScore = 0;
    if (secondaryText) {
      const rawSecondary = scoreOne(normalizedQuery, secondaryText);
      secondaryScore = Math.min(350, Math.floor(rawSecondary * 0.4));
    }
    return Math.max(primary, secondaryScore);
  }
  var CommandPaletteUI = class {
    constructor(root, callbacks) {
      this.instanceId = ++paletteSequence;
      this.overlay = null;
      this.input = null;
      this.list = null;
      this.entries = [];
      this.selectedIndex = -1;
      this.session = null;
      this.previouslyFocused = null;
      this.destroyed = false;
      this.root = root;
      this.callbacks = callbacks;
    }
    open(initialQuery) {
      if (this.destroyed) {
        return;
      }
      if (this.isOpen()) {
        if (initialQuery !== void 0 && this.input) {
          this.input.value = initialQuery;
          this.render();
        }
        this.focusInput();
        return;
      }
      const doc = this.root.ownerDocument;
      this.previouslyFocused = doc.activeElement instanceof HTMLElement ? doc.activeElement : null;
      this.session = new AbortController();
      const overlay = doc.createElement("div");
      overlay.className = "uv-palette-backdrop";
      overlay.innerHTML = `
      <div class="uv-palette" role="dialog" aria-modal="true" aria-label="Paleta de comandos">
        <div class="uv-palette-input-wrap">
          <span class="uv-palette-input-icon" aria-hidden="true">${SEARCH_ICON}</span>
          <input type="text" class="uv-palette-input" placeholder="Buscar pestañas, grupos y recientes… (usa &gt; para acciones)" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="uv-palette-list-${this.instanceId}" autocomplete="off" spellcheck="false">
        </div>
        <div class="uv-palette-list" id="uv-palette-list-${this.instanceId}" role="listbox" aria-label="Resultados"></div>
        <div class="uv-palette-footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> navegar</span>
          <span><kbd>Enter</kbd> abrir</span>
          <span><kbd>Esc</kbd> cerrar</span>
          <span class="uv-palette-footer-spacer"></span>
          <span><kbd>&gt;</kbd> acciones</span>
        </div>
      </div>`;
      this.root.appendChild(overlay);
      this.overlay = overlay;
      this.input = overlay.querySelector(".uv-palette-input");
      this.list = overlay.querySelector(".uv-palette-list");
      if (this.input) {
        this.input.value = initialQuery ?? "";
      }
      this.bindSessionEvents();
      this.render();
      this.focusInput();
    }
    close(restoreFocus = true) {
      if (!this.overlay) {
        return;
      }
      const previouslyFocused = this.previouslyFocused;
      this.previouslyFocused = null;
      this.session?.abort();
      this.session = null;
      this.overlay.remove();
      this.overlay = null;
      this.input = null;
      this.list = null;
      this.entries = [];
      this.selectedIndex = -1;
      this.callbacks.onClose?.();
      if (restoreFocus) {
        previouslyFocused?.focus?.();
      }
    }
    toggle() {
      if (this.isOpen()) {
        this.close(true);
      } else {
        this.open();
      }
    }
    isOpen() {
      return this.overlay !== null;
    }
    refresh() {
      if (!this.isOpen()) {
        return;
      }
      const previousIndex = this.selectedIndex;
      this.render();
      if (this.entries.length > 0) {
        this.setSelected(Math.max(0, Math.min(previousIndex, this.entries.length - 1)));
      }
    }
    destroy() {
      if (this.destroyed) {
        return;
      }
      this.destroyed = true;
      this.close(false);
    }
    bindSessionEvents() {
      const signal = this.session?.signal;
      const overlay = this.overlay;
      const input = this.input;
      const list = this.list;
      if (!signal || !overlay || !input || !list) {
        return;
      }
      input.addEventListener(
        "input",
        () => {
          this.render();
        },
        { signal }
      );
      input.addEventListener(
        "keydown",
        (event) => this.onInputKeyDown(event),
        { signal }
      );
      overlay.addEventListener(
        "click",
        (event) => {
          if (event.target === overlay) {
            this.close(true);
          }
        },
        { signal }
      );
      list.addEventListener(
        "click",
        (event) => {
          const item = event.target?.closest(
            ".uv-palette-item"
          );
          if (!item) {
            return;
          }
          const index = Number(item.dataset.index);
          if (Number.isInteger(index)) {
            this.activate(index);
          }
        },
        { signal }
      );
      list.addEventListener(
        "pointermove",
        (event) => {
          const item = event.target?.closest(
            ".uv-palette-item"
          );
          if (!item) {
            return;
          }
          const index = Number(item.dataset.index);
          if (Number.isInteger(index) && index !== this.selectedIndex) {
            this.setSelected(index);
          }
        },
        { signal }
      );
      const doc = this.root.ownerDocument;
      doc.addEventListener(
        "keydown",
        (event) => {
          if (event.key === "Escape" && this.isOpen()) {
            event.preventDefault();
            event.stopPropagation();
            this.close(true);
          }
        },
        { capture: true, signal }
      );
      window.addEventListener(
        "blur",
        () => {
          if (this.isOpen()) {
            this.close(false);
          }
        },
        { signal }
      );
    }
    focusInput() {
      const input = this.input;
      if (!input) {
        return;
      }
      window.setTimeout(() => {
        if (this.input !== input || !this.isOpen()) {
          return;
        }
        input.focus();
        input.select();
      }, 20);
    }
    onInputKeyDown(event) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        event.stopPropagation();
        this.moveSelection(1);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        this.moveSelection(-1);
        return;
      }
      if (event.key === "Home") {
        event.preventDefault();
        event.stopPropagation();
        this.setSelected(0);
        return;
      }
      if (event.key === "End") {
        event.preventDefault();
        event.stopPropagation();
        this.setSelected(this.entries.length - 1);
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        this.activate(this.selectedIndex);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        this.close(true);
      }
    }
    moveSelection(delta) {
      const count = this.entries.length;
      if (count === 0) {
        return;
      }
      if (this.selectedIndex < 0) {
        this.setSelected(delta > 0 ? 0 : count - 1);
        return;
      }
      const next = (this.selectedIndex + delta + count) % count;
      this.setSelected(next);
    }
    setSelected(index) {
      const list = this.list;
      if (!list) {
        return;
      }
      const previous = list.querySelector(".uv-palette-item.selected");
      if (previous) {
        previous.classList.remove("selected");
        previous.setAttribute("aria-selected", "false");
      }
      if (index < 0 || index >= this.entries.length) {
        this.selectedIndex = -1;
        this.input?.removeAttribute("aria-activedescendant");
        return;
      }
      this.selectedIndex = index;
      const option = list.querySelector(
        `.uv-palette-item[data-index="${index}"]`
      );
      if (!option) {
        return;
      }
      option.classList.add("selected");
      option.setAttribute("aria-selected", "true");
      const optionId = option.id || `uv-palette-option-${this.instanceId}-${index}`;
      option.id = optionId;
      this.input?.setAttribute("aria-activedescendant", optionId);
      const optionRect = option.getBoundingClientRect();
      const listRect = list.getBoundingClientRect();
      if (optionRect.top < listRect.top) {
        list.scrollTop -= listRect.top - optionRect.top + 4;
      } else if (optionRect.bottom > listRect.bottom) {
        list.scrollTop += optionRect.bottom - listRect.bottom + 4;
      }
    }
    activate(index) {
      const entry = this.entries[index];
      if (!entry) {
        return;
      }
      this.close(false);
      switch (entry.kind) {
        case "tab":
          this.callbacks.onSelectTab(entry.id);
          break;
        case "group":
          this.callbacks.onToggleGroup(entry.id);
          break;
        case "recent":
          if (entry.recent) {
            this.callbacks.onOpenRecent(entry.recent.filePath);
          }
          break;
        case "action":
          this.callbacks.onRunAction(entry.id);
          break;
      }
    }
    readData() {
      try {
        const data = this.callbacks.getData();
        return {
          tabs: Array.isArray(data?.tabs) ? data.tabs : [],
          groups: Array.isArray(data?.groups) ? data.groups : [],
          recent: Array.isArray(data?.recent) ? data.recent : [],
          actions: Array.isArray(data?.actions) ? data.actions : []
        };
      } catch (error) {
        console.warn("No se pudieron leer los datos de la paleta", error);
        return { tabs: [], groups: [], recent: [], actions: [] };
      }
    }
    render() {
      const list = this.list;
      const input = this.input;
      if (!list || !input) {
        return;
      }
      const raw = input.value;
      const actionMode = raw.startsWith(">");
      const data = this.readData();
      const entries = [];
      if (actionMode) {
        for (const action of data.actions) {
          const score = scorePaletteMatch(raw, action.label, joinSearch(action.hint, action.keywords));
          if (score > 0) {
            entries.push({ kind: "action", id: action.id, score, action });
          }
        }
      } else {
        for (const tab of data.tabs) {
          const secondary = joinSearch(tab.filePath, tab.groupTitle);
          const score = scorePaletteMatch(raw, tab.fileName, secondary);
          if (score > 0) {
            entries.push({ kind: "tab", id: tab.id, score, tab });
          }
        }
        for (const group of data.groups) {
          const label = group.title.trim() || "Sin nombre";
          const score = scorePaletteMatch(raw, label, "grupo");
          if (score > 0) {
            entries.push({ kind: "group", id: group.id, score, group });
          }
        }
        for (const recent of data.recent) {
          const score = scorePaletteMatch(raw, recent.fileName, recent.filePath);
          if (score > 0) {
            entries.push({ kind: "recent", id: recent.filePath, score, recent });
          }
        }
      }
      entries.sort(
        (a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.score - a.score
      );
      this.entries = entries;
      if (entries.length === 0) {
        list.innerHTML = `<div class="uv-palette-empty">${actionMode ? "No hay acciones que coincidan" : "Sin resultados"}</div>`;
        list.scrollTop = 0;
        this.setSelected(-1);
        return;
      }
      const html = [];
      let currentKind = null;
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index];
        if (entry.kind !== currentKind) {
          currentKind = entry.kind;
          html.push(
            `<div class="uv-palette-section" role="presentation">${SECTION_LABELS[entry.kind]}</div>`
          );
        }
        html.push(this.renderEntry(entry, index));
      }
      list.innerHTML = html.join("");
      list.scrollTop = 0;
      this.setSelected(0);
    }
    renderEntry(entry, index) {
      const selected = index === 0;
      const optionId = `uv-palette-option-${this.instanceId}-${index}`;
      const baseAttrs = `class="uv-palette-item${selected ? " selected" : ""}" role="option" id="${optionId}" data-index="${index}" aria-selected="${selected}"`;
      if (entry.kind === "tab" && entry.tab) {
        const tab = entry.tab;
        const groupBadge = tab.groupTitle ? `<span class="uv-palette-badge uv-palette-group-badge" data-group-color="${escapeAttr(tab.groupColor ?? "grey")}"><span class="uv-palette-group-dot"></span>${escapeHtml(tab.groupTitle)}</span>` : "";
        return `<div ${baseAttrs}>
        <span class="uv-palette-icon ${fileKindClass(tab.extension)}">${fileIconSvg(tab.extension)}</span>
        <span class="uv-palette-main">
          <span class="uv-palette-title">${escapeHtml(tab.fileName)}${tab.dirty ? '<span class="uv-palette-dirty" title="Cambios sin guardar">•</span>' : ""}</span>
          <span class="uv-palette-sub">${escapeHtml(tab.filePath)}</span>
        </span>
        ${tab.active ? '<span class="uv-palette-badge uv-palette-badge-accent">Activa</span>' : ""}
        ${groupBadge}
      </div>`;
      }
      if (entry.kind === "group" && entry.group) {
        const group = entry.group;
        const title = group.title.trim() || "Sin nombre";
        const count = `${group.tabCount} ${group.tabCount === 1 ? "pestaña" : "pestañas"}`;
        return `<div ${baseAttrs}>
        <span class="uv-palette-icon uv-palette-group-icon" data-group-color="${escapeAttr(group.color)}"><span class="uv-palette-group-dot"></span></span>
        <span class="uv-palette-main">
          <span class="uv-palette-title">${escapeHtml(title)}</span>
          <span class="uv-palette-sub">${escapeHtml(count)}${group.collapsed ? " · Contraído" : ""}</span>
        </span>
        <span class="uv-palette-badge">${group.collapsed ? "Expandir" : "Contraer"}</span>
      </div>`;
      }
      if (entry.kind === "recent" && entry.recent) {
        const recent = entry.recent;
        return `<div ${baseAttrs}>
        <span class="uv-palette-icon ${fileKindClass(recent.extension)}">${fileIconSvg(recent.extension)}</span>
        <span class="uv-palette-main">
          <span class="uv-palette-title">${escapeHtml(recent.fileName)}</span>
          <span class="uv-palette-sub">${escapeHtml(recent.filePath)}</span>
        </span>
      </div>`;
      }
      if (entry.kind === "action" && entry.action) {
        const action = entry.action;
        return `<div ${baseAttrs}>
        <span class="uv-palette-icon uv-palette-action-icon" aria-hidden="true">${icons.chevronRight}</span>
        <span class="uv-palette-main">
          <span class="uv-palette-title">${escapeHtml(action.label)}</span>
          ${action.hint ? `<span class="uv-palette-sub">${escapeHtml(action.hint)}</span>` : ""}
        </span>
        ${action.shortcut ? `<kbd class="uv-palette-shortcut">${escapeHtml(action.shortcut)}</kbd>` : ""}
      </div>`;
      }
      return "";
    }
  };
  function joinSearch(...parts) {
    return parts.filter((part) => typeof part === "string" && part.length > 0).join(" ");
  }

  // src/tab-group-ui.ts
  var VIEWPORT_MARGIN = 8;
  var MENU_GAP = 6;
  function containsTarget(element, target) {
    return !!element && !!target && element.contains(target);
  }
  function clamp(value, min, max) {
    return Math.max(min, Math.min(value, max));
  }
  var TabGroupUI = class {
    constructor(root) {
      this.controller = new AbortController();
      this.popover = null;
      this.contextMenu = null;
      this.destroyed = false;
      /* ------------------------------------------------------------------ */
      /* Eventos globales                                                    */
      /* ------------------------------------------------------------------ */
      this.onDocumentPointerDown = (event) => {
        const target = event.target;
        if (!target) {
          return;
        }
        const popover = this.popover;
        if (popover && !containsTarget(popover.element, target) && !containsTarget(popover.anchor, target)) {
          this.closeGroupPopover();
        }
        const menu = this.contextMenu;
        if (menu && !containsTarget(menu.element, target)) {
          this.closeTabContextMenu();
        }
      };
      this.onDocumentKeyDown = (event) => {
        if (event.key !== "Escape") {
          return;
        }
        if (this.contextMenu) {
          event.preventDefault();
          event.stopPropagation();
          this.closeTabContextMenu();
          return;
        }
        if (this.popover) {
          event.preventDefault();
          event.stopPropagation();
          this.closeGroupPopover(true);
        }
      };
      this.onWindowResize = () => {
        if (this.popover) {
          this.positionGroupPopover();
        }
        if (this.contextMenu) {
          this.positionContextMenu();
        }
      };
      this.onWindowBlur = () => {
        this.closeAll();
      };
      this.onDocumentScroll = (event) => {
        const target = event.target;
        if (this.popover && containsTarget(this.popover.element, target) || this.contextMenu && containsTarget(this.contextMenu.element, target)) {
          return;
        }
        if (target instanceof HTMLElement && target.classList.contains("uv-tabs")) {
          if (this.popover && this.popover.anchor.isConnected) {
            this.positionGroupPopover();
          }
          if (this.contextMenu) {
            this.closeTabContextMenu();
          }
          return;
        }
        if (this.popover) {
          this.closeGroupPopover();
        }
        if (this.contextMenu) {
          this.closeTabContextMenu();
        }
      };
      this.root = root ?? document.body;
      const signal = this.controller.signal;
      document.addEventListener("pointerdown", this.onDocumentPointerDown, {
        capture: true,
        signal
      });
      document.addEventListener("keydown", this.onDocumentKeyDown, {
        capture: true,
        signal
      });
      window.addEventListener("resize", this.onWindowResize, { signal });
      window.addEventListener("blur", this.onWindowBlur, { signal });
      document.addEventListener("scroll", this.onDocumentScroll, {
        capture: true,
        signal
      });
    }
    /* ------------------------------------------------------------------ */
    /* Popover de grupo                                                    */
    /* ------------------------------------------------------------------ */
    openGroupPopover(anchor, group, callbacks) {
      if (this.destroyed) {
        return;
      }
      this.closeTabContextMenu();
      const existing = this.popover;
      if (existing) {
        existing.controller.abort();
        existing.callbacks.onClose?.();
        existing.element.remove();
        this.popover = null;
      }
      const element = document.createElement("div");
      element.className = "uv-tab-group-popover";
      element.setAttribute("role", "dialog");
      element.setAttribute("aria-label", "Editar grupo");
      element.dataset.groupId = group.id;
      element.dataset.groupColor = group.color;
      const swatches = TAB_GROUP_COLORS.map(
        (spec) => `
        <button type="button" class="uv-group-swatch" data-color="${spec.id}" title="${escapeAttr(spec.label)}" aria-label="${escapeHtml(spec.label)}" aria-pressed="${spec.id === group.color}"></button>`
      ).join("");
      element.innerHTML = `
      <div class="uv-group-popover-input-wrap">
        <input type="text" class="uv-tab-group-input" placeholder="Nombre del grupo" aria-label="Nombre del grupo" autocomplete="off" spellcheck="false">
      </div>
      <div class="uv-group-swatches" role="group" aria-label="Color del grupo">
        ${swatches}
        <button type="button" class="uv-group-swatch-auto" title="Color automático">Auto</button>
      </div>
      <div class="uv-group-popover-sep" role="separator"></div>
      <div class="uv-group-popover-actions">
        <button type="button" class="uv-group-popover-btn" data-action="collapse"></button>
        <button type="button" class="uv-group-popover-btn" data-action="ungroup">Desagrupar</button>
        <button type="button" class="uv-group-popover-btn danger" data-action="close-group">Cerrar grupo</button>
      </div>`;
      const input = element.querySelector(".uv-tab-group-input");
      const collapseButton = element.querySelector(
        '[data-action="collapse"]'
      );
      if (!input || !collapseButton) {
        return;
      }
      input.value = group.title;
      const popoverController = new AbortController();
      this.root.appendChild(element);
      this.popover = {
        element,
        input,
        collapseButton,
        anchor,
        groupId: group.id,
        collapsed: group.collapsed,
        callbacks,
        controller: popoverController
      };
      this.updateGroupPopover(group);
      this.positionGroupPopover();
      this.bindGroupPopoverEvents(element, popoverController.signal);
      window.setTimeout(() => {
        if (this.popover?.element !== element) {
          return;
        }
        input.focus();
        input.select();
      }, 20);
    }
    updateGroupPopover(group) {
      const state2 = this.popover;
      if (!state2 || state2.groupId !== group.id) {
        return;
      }
      const freshAnchor = Array.from(
        document.querySelectorAll(".uv-tab-group-header")
      ).find((element) => element.dataset.groupId === group.id);
      if (freshAnchor) {
        state2.anchor = freshAnchor;
      }
      state2.collapsed = group.collapsed;
      state2.element.dataset.groupColor = group.color;
      state2.element.setAttribute(
        "aria-label",
        group.title ? `Editar grupo «${group.title}»` : "Editar grupo sin nombre"
      );
      state2.collapseButton.textContent = group.collapsed ? "Expandir grupo" : "Contraer grupo";
      state2.element.querySelectorAll(".uv-group-swatch[data-color]").forEach((swatch) => {
        swatch.setAttribute("aria-pressed", String(swatch.dataset.color === group.color));
      });
      if (document.activeElement !== state2.input && state2.input.value !== group.title) {
        state2.input.value = group.title;
      }
      this.positionGroupPopover();
    }
    updateGroupPopoverAnchor(anchor) {
      if (!this.popover || !anchor) {
        return;
      }
      this.popover.anchor = anchor;
      this.positionGroupPopover();
    }
    closeGroupPopover(restoreFocus = false) {
      const state2 = this.popover;
      if (!state2) {
        return;
      }
      this.popover = null;
      state2.controller.abort();
      state2.element.remove();
      state2.callbacks.onClose?.();
      if (restoreFocus && state2.anchor.isConnected) {
        state2.anchor.focus();
      }
    }
    isGroupPopoverOpen() {
      return this.popover !== null;
    }
    getOpenPopoverGroupId() {
      return this.popover?.groupId ?? null;
    }
    bindGroupPopoverEvents(element, signal) {
      const input = element.querySelector(".uv-tab-group-input");
      const swatches = element.querySelector(".uv-group-swatches");
      const actions = element.querySelector(".uv-group-popover-actions");
      input?.addEventListener(
        "input",
        () => {
          const state2 = this.popover;
          if (!state2 || state2.element !== element) {
            return;
          }
          state2.callbacks.onRename(state2.groupId, input.value);
        },
        { signal }
      );
      input?.addEventListener(
        "keydown",
        (event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            this.closeGroupPopover(true);
          }
        },
        { signal }
      );
      swatches?.addEventListener(
        "click",
        (event) => {
          const target = event.target;
          const button = target?.closest("button");
          const state2 = this.popover;
          if (!button || !state2 || state2.element !== element) {
            return;
          }
          if (button.classList.contains("uv-group-swatch-auto")) {
            state2.callbacks.onColorChange(state2.groupId, null);
            return;
          }
          const color = button.dataset.color;
          if (isKnownColor(color)) {
            this.updatePopoverSwatches(element, color);
            state2.callbacks.onColorChange(state2.groupId, color);
          }
        },
        { signal }
      );
      actions?.addEventListener(
        "click",
        (event) => {
          const target = event.target;
          const button = target?.closest("[data-action]");
          const state2 = this.popover;
          if (!button || !state2 || state2.element !== element) {
            return;
          }
          const action = button.dataset.action;
          if (action === "collapse") {
            state2.collapsed = !state2.collapsed;
            state2.collapseButton.textContent = state2.collapsed ? "Expandir grupo" : "Contraer grupo";
            state2.callbacks.onToggleCollapse(state2.groupId);
            return;
          }
          if (action === "ungroup") {
            state2.callbacks.onUngroup(state2.groupId);
            this.closeGroupPopover();
            return;
          }
          if (action === "close-group") {
            state2.callbacks.onCloseGroup(state2.groupId);
            this.closeGroupPopover();
          }
        },
        { signal }
      );
    }
    updatePopoverSwatches(element, color) {
      element.querySelectorAll(".uv-group-swatch[data-color]").forEach((swatch) => {
        swatch.setAttribute("aria-pressed", String(swatch.dataset.color === color));
      });
    }
    positionGroupPopover() {
      const state2 = this.popover;
      if (!state2 || !state2.anchor.isConnected) {
        return;
      }
      const anchorRect = state2.anchor.getBoundingClientRect();
      const element = state2.element;
      const width = Math.min(300, window.innerWidth - VIEWPORT_MARGIN * 2);
      element.style.width = `${width}px`;
      element.style.maxHeight = "";
      const height = element.offsetHeight;
      const spaceBelow = window.innerHeight - anchorRect.bottom - MENU_GAP - VIEWPORT_MARGIN;
      const spaceAbove = anchorRect.top - MENU_GAP - VIEWPORT_MARGIN;
      let top = anchorRect.bottom + MENU_GAP;
      let maxHeight = Math.max(180, spaceBelow);
      if (height > spaceBelow && spaceAbove > spaceBelow) {
        maxHeight = Math.max(180, spaceAbove);
        top = Math.max(VIEWPORT_MARGIN, anchorRect.top - Math.min(height, maxHeight) - MENU_GAP);
      }
      element.style.maxHeight = `${maxHeight}px`;
      element.style.left = `${clamp(
        anchorRect.left,
        VIEWPORT_MARGIN,
        window.innerWidth - width - VIEWPORT_MARGIN
      )}px`;
      element.style.top = `${Math.max(VIEWPORT_MARGIN, top)}px`;
    }
    /* ------------------------------------------------------------------ */
    /* Menú contextual de pestaña                                          */
    /* ------------------------------------------------------------------ */
    openTabContextMenu(x, y, input, callbacks) {
      if (this.destroyed) {
        return;
      }
      this.closeGroupPopover();
      const previous = this.contextMenu;
      if (previous) {
        previous.callbacks.onClose?.();
        previous.element.remove();
        this.contextMenu = null;
      }
      const element = document.createElement("div");
      element.className = "uv-tab-context-menu";
      element.setAttribute("role", "menu");
      element.setAttribute("aria-label", `Opciones de ${input.tabName}`);
      element.tabIndex = -1;
      const otherGroups = input.groups.filter((group) => group.id !== input.groupId);
      const activate = (callback) => {
        return () => {
          this.closeTabContextMenu();
          callback();
        };
      };
      appendContextItem(
        element,
        "Añadir a un nuevo grupo",
        activate(() => {
          callbacks.onAddToNewGroup(input.tabId);
        })
      );
      if (!input.groupId && input.groups.length > 0) {
        appendContextSection(element, "Añadir al grupo");
        for (const group of input.groups) {
          appendContextGroupItem(
            element,
            group,
            activate(() => {
              callbacks.onAddToGroup(input.tabId, group.id);
            })
          );
        }
      } else if (input.groupId) {
        if (otherGroups.length > 0) {
          appendContextSection(element, "Mover al grupo");
          for (const group of otherGroups) {
            appendContextGroupItem(
              element,
              group,
              activate(() => {
                callbacks.onAddToGroup(input.tabId, group.id);
              })
            );
          }
        }
        appendContextItem(
          element,
          "Quitar del grupo",
          activate(() => {
            callbacks.onRemoveFromGroup(input.tabId);
          })
        );
        const currentGroupId = input.groupId;
        appendContextItem(
          element,
          "Editar grupo…",
          activate(() => {
            callbacks.onEditGroup(currentGroupId);
          })
        );
      }
      appendContextSeparator(element);
      if (callbacks.onOpenInSplit && input.hasOtherTabs) {
        const openInSplit = callbacks.onOpenInSplit;
        appendContextItem(
          element,
          "Abrir en vista dividida",
          activate(() => {
            openInSplit(input.tabId);
          })
        );
      }
      if (callbacks.onOpenFileLocation) {
        const openLocation = callbacks.onOpenFileLocation;
        appendContextItem(
          element,
          "Abrir ubicación del archivo",
          activate(() => {
            openLocation(input.tabId);
          })
        );
      }
      if (input.shareEnabled) {
        const devices = input.shareDevices ?? [];
        appendContextSeparator(element);
        if (devices.length > 0 && callbacks.onSendToDevice) {
          const sendToDevice = callbacks.onSendToDevice;
          appendContextSection(element, "Enviar a dispositivo");
          for (const dev of devices) {
            appendShareDeviceItem(
              element,
              dev.name,
              dev.online,
              activate(() => {
                sendToDevice(input.tabId, dev.id);
              })
            );
          }
        } else if (callbacks.onOpenShareDevices) {
          const openDevices = callbacks.onOpenShareDevices;
          appendContextItem(
            element,
            "Emparejar dispositivo…",
            activate(() => {
              openDevices();
            })
          );
        }
        if (callbacks.onQuickShareQr) {
          const quickQr = callbacks.onQuickShareQr;
          appendContextItem(
            element,
            "Compartir por QR rápido…",
            activate(() => {
              quickQr(input.tabId);
            })
          );
        }
      }
      if (callbacks.onOpenFileLocation || input.shareEnabled) {
        appendContextSeparator(element);
      }
      appendContextItem(
        element,
        "Cerrar pestaña",
        activate(() => {
          callbacks.onCloseTab(input.tabId);
        })
      );
      appendContextItem(
        element,
        "Cerrar otras pestañas",
        activate(() => {
          callbacks.onCloseOtherTabs(input.tabId);
        }),
        !input.hasOtherTabs
      );
      const menuController = new AbortController();
      this.root.appendChild(element);
      this.contextMenu = {
        element,
        anchorPoint: { x, y },
        callbacks,
        controller: menuController
      };
      this.positionContextMenu();
      this.bindContextMenuEvents(element, menuController.signal);
      requestAnimationFrame(() => {
        if (this.contextMenu?.element !== element) {
          return;
        }
        this.contextMenuItems()[0]?.focus();
      });
    }
    closeTabContextMenu() {
      const state2 = this.contextMenu;
      if (!state2) {
        return;
      }
      this.contextMenu = null;
      state2.controller.abort();
      state2.element.remove();
      state2.callbacks.onClose?.();
    }
    isTabContextMenuOpen() {
      return this.contextMenu !== null;
    }
    closeAll() {
      this.closeGroupPopover();
      this.closeTabContextMenu();
    }
    destroy() {
      if (this.destroyed) {
        return;
      }
      this.destroyed = true;
      this.controller.abort();
      this.popover?.element.remove();
      this.contextMenu?.element.remove();
      this.popover = null;
      this.contextMenu = null;
    }
    contextMenuItems() {
      const element = this.contextMenu?.element;
      if (!element) {
        return [];
      }
      return Array.from(
        element.querySelectorAll(".uv-tab-context-item:not([disabled])")
      );
    }
    bindContextMenuEvents(element, signal) {
      element.addEventListener(
        "keydown",
        (event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            this.closeTabContextMenu();
            return;
          }
          const items = this.contextMenuItems();
          if (items.length === 0) {
            return;
          }
          const current = event.target.closest(
            ".uv-tab-context-item"
          );
          const index = current ? items.indexOf(current) : -1;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (index === -1) {
              items[event.key === "ArrowDown" ? 0 : items.length - 1]?.focus();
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
          if (event.key === "Enter" || event.key === " ") {
            if (!current || current.disabled) {
              return;
            }
            event.preventDefault();
            current.click();
          }
        },
        { signal }
      );
    }
    positionContextMenu() {
      const state2 = this.contextMenu;
      if (!state2) {
        return;
      }
      const element = state2.element;
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      let left = state2.anchorPoint.x;
      let top = state2.anchorPoint.y;
      if (left + width > window.innerWidth - VIEWPORT_MARGIN) {
        left = state2.anchorPoint.x - width;
      }
      if (top + height > window.innerHeight - VIEWPORT_MARGIN) {
        top = state2.anchorPoint.y - height;
      }
      element.style.left = `${clamp(
        left,
        VIEWPORT_MARGIN,
        Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN)
      )}px`;
      element.style.top = `${clamp(
        top,
        VIEWPORT_MARGIN,
        Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN)
      )}px`;
    }
  };
  function isKnownColor(value) {
    return TAB_GROUP_COLORS.some((spec) => spec.id === value);
  }
  function appendContextItem(menu, label, onActivate, disabled = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "uv-tab-context-item";
    button.setAttribute("role", "menuitem");
    button.tabIndex = -1;
    button.textContent = label;
    button.disabled = disabled;
    button.addEventListener("click", () => {
      if (!button.disabled) {
        onActivate();
      }
    });
    menu.appendChild(button);
  }
  function appendContextGroupItem(menu, group, onActivate) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "uv-tab-context-item uv-tab-context-group-item";
    button.setAttribute("role", "menuitem");
    button.tabIndex = -1;
    button.dataset.groupColor = group.color;
    const dot = document.createElement("span");
    dot.className = "uv-tab-context-dot";
    dot.setAttribute("aria-hidden", "true");
    const name = document.createElement("span");
    name.className = "uv-tab-context-item-label";
    name.textContent = group.title || "Sin nombre";
    button.append(dot, name);
    button.addEventListener("click", onActivate);
    menu.appendChild(button);
  }
  function appendContextSection(menu, label) {
    const section = document.createElement("div");
    section.className = "uv-tab-context-section";
    section.setAttribute("role", "presentation");
    section.textContent = label;
    menu.appendChild(section);
  }
  function appendContextSeparator(menu) {
    const separator = document.createElement("div");
    separator.className = "uv-tab-context-sep";
    separator.setAttribute("role", "separator");
    menu.appendChild(separator);
  }
  function appendShareDeviceItem(menu, name, online, onActivate) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "uv-tab-context-item uv-tab-context-group-item";
    button.setAttribute("role", "menuitem");
    button.tabIndex = -1;
    const dot = document.createElement("span");
    dot.className = `uv-tab-context-share-dot${online ? " online" : ""}`;
    dot.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "uv-tab-context-item-label";
    label.textContent = name;
    button.append(dot, label);
    button.addEventListener("click", onActivate);
    menu.appendChild(button);
  }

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
  var STORAGE_SPLIT_RATIO = "uv-split-ratio";
  var state = {
    tabs: [],
    activeTabId: null,
    splitLeftTabId: null,
    splitRightTabId: null,
    splitRatio: 0.5,
    plugins: [],
    theme: "system",
    effectiveTheme: "light",
    recent: [],
    lastTabs: [],
    tabGroups: [],
    savedTabGroups: [],
    savedTabGroupMap: {}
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
  var splitBtn;
  var splitDividerEl;
  var pluginsBtn;
  var devicesBtn;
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
  var tabGroupUI = null;
  var shareDevicesUI = null;
  var commandPalette = null;
  var shareStatus = null;
  var SHARE_PLUGIN_ID = "visor-share";
  var GROUP_COLLAPSE_ANIM_MS = 170;
  var collapsingGroupTimers = /* @__PURE__ */ new Map();
  var tabGroupsRestored = false;
  var systemQuery;
  var lastWindowTheme = null;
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
  var revealedTabId = null;
  var SESSION_TABS = 500;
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
  var STORAGE_TAB_GROUPS = "uv_tab_groups";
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
    if (!hasTauri()) {
      wireDomDragAndDrop();
    }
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
    tabGroupUI = new TabGroupUI(modalRootEl);
    shareDevicesUI = new ShareDevicesUI(modalRootEl, {
      getStatus: () => invoke("share_get_status"),
      startPairing: () => invoke("share_start_pairing"),
      stopServer: () => invoke("share_stop_server"),
      renameDevice: (deviceId, name) => invoke("share_rename_device", { deviceId, name }),
      removeDevice: (deviceId) => invoke("share_remove_device", { deviceId }),
      sendNote: (text, deviceId) => invoke("share_send_note", { text, deviceId: deviceId ?? null }),
      getNotes: () => invoke("share_get_notes"),
      openExternal: (url) => invoke("open_external_url", { url }),
      notify
    });
    commandPalette = new CommandPaletteUI(modalRootEl, {
      getData: buildCommandPaletteData,
      onSelectTab: (tabId) => {
        activateTab(tabId);
        centerTabInTabs(tabId);
      },
      onToggleGroup: (groupId) => {
        toggleGroupCollapsedFromUI(groupId);
      },
      onOpenRecent: (filePath) => {
        void openFile(filePath);
      },
      onRunAction: (actionId) => {
        runPaletteAction(actionId);
      }
    });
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
  async function detectHostPlatform() {
    if (!hasTauri()) {
      return;
    }
    try {
      const platform = await invoke("get_platform");
      if (typeof platform === "string") {
        setHostPlatform(platform);
      }
    } catch (error) {
      console.warn("El host no informó de su plataforma; se usa el userAgent.", error);
    }
  }
  async function bootstrap() {
    try {
      await detectHostPlatform();
      await installOpenFilesListener();
      await installCloseRequestedListener();
      await installShareUpdatedListener();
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
    if (hasTauri() && await invoke("take_recovery_notice").catch(() => false)) {
      notify(
        "El motor web se cerró de forma inesperada. Se han restaurado las pestañas; los cambios sin guardar se han perdido.",
        "warning"
      );
    }
    if (!hasTauri()) {
      notify(
        "La interfaz se está ejecutando fuera de Tauri. Algunas funciones de escritorio no estarán disponibles.",
        "warning"
      );
    }
  }
  function finishStartup() {
    startupPending = false;
    tabGroupsRestored = true;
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
    splitBtn = requireElement("uv-btn-split");
    splitDividerEl = requireElement("uv-split-divider");
    pluginsBtn = requireElement("uv-btn-plugins");
    devicesBtn = requireElement("uv-btn-devices");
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
    splitBtn.addEventListener("click", () => {
      toggleSplitView();
    });
    wireSplitView();
    pluginsBtn.addEventListener("click", () => {
      pluginManager?.open();
    });
    devicesBtn.addEventListener("click", () => {
      void shareDevicesUI?.openDevices(false);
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
      const groupHeader = target.closest(".uv-tab-group-header");
      if (groupHeader) {
        const groupId = groupHeader.dataset.groupId;
        if (groupId) {
          onGroupHeaderClick(groupId, event.detail);
        }
        return;
      }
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
    tabsEl.addEventListener("contextmenu", (event) => {
      const target = event.target;
      const groupHeader = target.closest(".uv-tab-group-header");
      if (groupHeader) {
        event.preventDefault();
        const groupId = groupHeader.dataset.groupId;
        if (groupId) {
          openGroupPopoverFor(groupId);
        }
        return;
      }
      const tabElement = target.closest(".uv-tab");
      const tabId = tabElement?.dataset.tabId;
      if (!tabElement || !tabId) {
        return;
      }
      event.preventDefault();
      let x = event.clientX;
      let y = event.clientY;
      if (x === 0 && y === 0) {
        const rect = tabElement.getBoundingClientRect();
        x = rect.left + 8;
        y = rect.bottom;
      }
      openTabContextMenuFor(tabId, x, y);
    });
    tabsEl.addEventListener("keydown", (event) => {
      const headerElement = event.target.closest(
        ".uv-tab-group-header"
      );
      const headerGroupId = headerElement?.dataset.groupId;
      if (headerElement && headerGroupId) {
        if (event.key === "F10" && event.shiftKey) {
          event.preventDefault();
          openGroupPopoverFor(headerGroupId);
        }
        return;
      }
      const tabElement = event.target.closest(".uv-tab");
      const tabId = tabElement?.dataset.tabId;
      if (!tabElement || !tabId) {
        return;
      }
      if (event.key === "F10" && event.shiftKey) {
        event.preventDefault();
        const rect = tabElement.getBoundingClientRect();
        openTabContextMenuFor(tabId, rect.left + 8, rect.bottom);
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
  function findGroup(groupId) {
    return getGroupById(state.tabGroups, groupId);
  }
  function findGroupHeaderEl(groupId) {
    return Array.from(tabsEl.querySelectorAll(".uv-tab-group-header")).find(
      (element) => element.dataset.groupId === groupId
    ) ?? null;
  }
  function nearestTabOutsideGroup(groupId) {
    const openTabs = state.tabs.filter((tab) => !tab.closed);
    const first = openTabs.findIndex((tab) => tab.groupId === groupId);
    if (first < 0) {
      return null;
    }
    for (let index = first; index < openTabs.length; index += 1) {
      const tab = openTabs[index];
      if (tab && tab.groupId !== groupId) {
        return tab;
      }
    }
    for (let index = first - 1; index >= 0; index -= 1) {
      const tab = openTabs[index];
      if (tab && tab.groupId !== groupId) {
        return tab;
      }
    }
    return null;
  }
  function commitTabGroupsChange() {
    pruneEmptyGroups(state.tabs, state.tabGroups);
    revealedTabId = null;
    renderTabBar();
    const popoverGroupId = tabGroupUI?.getOpenPopoverGroupId() ?? null;
    if (popoverGroupId) {
      const group = findGroup(popoverGroupId);
      if (group) {
        tabGroupUI?.updateGroupPopover(group);
        tabGroupUI?.updateGroupPopoverAnchor(findGroupHeaderEl(popoverGroupId));
      } else {
        tabGroupUI?.closeGroupPopover();
      }
    }
    saveStateSoon();
  }
  var groupHeaderClickTimer = 0;
  var groupHeaderClickGroupId = null;
  function onGroupHeaderClick(groupId, detail) {
    const sameGroup = groupHeaderClickGroupId === groupId;
    if (groupHeaderClickTimer && !sameGroup && groupHeaderClickGroupId) {
      const pendingId = groupHeaderClickGroupId;
      window.clearTimeout(groupHeaderClickTimer);
      groupHeaderClickTimer = 0;
      groupHeaderClickGroupId = null;
      toggleGroupCollapsedFromUI(pendingId);
    } else {
      window.clearTimeout(groupHeaderClickTimer);
      groupHeaderClickTimer = 0;
      groupHeaderClickGroupId = null;
    }
    if (detail >= 2 && sameGroup) {
      openGroupPopoverFor(groupId);
      return;
    }
    if (detail === 0) {
      toggleGroupCollapsedFromUI(groupId);
      return;
    }
    groupHeaderClickGroupId = groupId;
    groupHeaderClickTimer = window.setTimeout(() => {
      groupHeaderClickTimer = 0;
      groupHeaderClickGroupId = null;
      toggleGroupCollapsedFromUI(groupId);
    }, 220);
  }
  function prefersReducedMotion() {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  }
  function toggleGroupCollapsedFromUI(groupId) {
    const existingTimer = collapsingGroupTimers.get(groupId);
    if (existingTimer !== void 0) {
      window.clearTimeout(existingTimer);
      collapsingGroupTimers.delete(groupId);
    }
    const currentGroup = findGroup(groupId);
    if (!currentGroup) {
      return;
    }
    const willCollapse = !currentGroup.collapsed;
    const reduced = prefersReducedMotion();
    if (willCollapse && !reduced) {
      const memberEls = Array.from(
        tabsEl.querySelectorAll(`.uv-tab[data-group-id="${groupId}"]:not([hidden])`)
      );
      if (memberEls.length > 0) {
        for (const el of memberEls) {
          el.classList.add("uv-tab-group-animating");
        }
        void tabsEl.offsetWidth;
        for (const el of memberEls) {
          el.classList.add("uv-tab-group-collapsing");
        }
        const timer = window.setTimeout(() => {
          collapsingGroupTimers.delete(groupId);
          applyGroupCollapseToggle(groupId, true);
          const header = findGroupHeaderEl(groupId);
          if (header) {
            header.classList.add("uv-tab-group-just-collapsed");
            window.setTimeout(() => header.classList.remove("uv-tab-group-just-collapsed"), 220);
          }
        }, GROUP_COLLAPSE_ANIM_MS);
        collapsingGroupTimers.set(groupId, timer);
        return;
      }
    }
    applyGroupCollapseToggle(groupId, willCollapse);
    if (!willCollapse && !reduced) {
      const memberEls = Array.from(
        tabsEl.querySelectorAll(`.uv-tab[data-group-id="${groupId}"]:not([hidden])`)
      );
      if (memberEls.length > 0) {
        for (const el of memberEls) {
          el.classList.add("uv-tab-group-entering");
        }
        void tabsEl.offsetWidth;
        for (const el of memberEls) {
          el.classList.add("uv-tab-group-animating");
          el.classList.remove("uv-tab-group-entering");
        }
        window.setTimeout(() => {
          for (const el of memberEls) {
            el.classList.remove("uv-tab-group-animating");
          }
        }, GROUP_COLLAPSE_ANIM_MS + 30);
      }
    }
  }
  function applyGroupCollapseToggle(groupId, collapsed) {
    if (!setGroupCollapsed(state.tabGroups, groupId, collapsed)) {
      return;
    }
    commitTabGroupsChange();
  }
  function groupPopoverCallbacks() {
    return {
      onRename: (groupId, title) => {
        if (renameGroup(state.tabGroups, groupId, title)) {
          commitTabGroupsChange();
        }
      },
      onColorChange: (groupId, color) => {
        const applied = setGroupColor(
          state.tabGroups,
          groupId,
          color !== null && isTabGroupColor(color) ? color : null
        );
        if (applied !== null) {
          commitTabGroupsChange();
        }
      },
      onToggleCollapse: (groupId) => {
        toggleGroupCollapsedFromUI(groupId);
      },
      onUngroup: (groupId) => {
        tabGroupUI?.closeGroupPopover();
        if (ungroupTabs(state.tabs, state.tabGroups, groupId)) {
          commitTabGroupsChange();
        }
      },
      onCloseGroup: (groupId) => {
        tabGroupUI?.closeGroupPopover();
        void closeGroup(groupId);
      }
    };
  }
  function openGroupPopoverFor(groupId) {
    const group = findGroup(groupId);
    if (!group || !tabGroupUI) {
      return;
    }
    closeTabsMenu();
    closeNewDocumentMenu();
    const header = findGroupHeaderEl(groupId);
    if (!header) {
      return;
    }
    scrollElementIntoTabs(header);
    tabGroupUI.openGroupPopover(header, group, groupPopoverCallbacks());
  }
  function tabContextMenuCallbacks() {
    return {
      onAddToNewGroup: (tabId) => {
        addTabToNewGroup(tabId);
      },
      onAddToGroup: (tabId, groupId) => {
        if (addTabToGroup(state.tabs, state.tabGroups, tabId, groupId)) {
          const group = findGroup(groupId);
          if (group?.collapsed && state.activeTabId === tabId) {
            setGroupCollapsed(state.tabGroups, groupId, false);
          }
          commitTabGroupsChange();
        }
      },
      onRemoveFromGroup: (tabId) => {
        if (removeTabFromGroup(state.tabs, state.tabGroups, tabId)) {
          commitTabGroupsChange();
        }
      },
      onEditGroup: (groupId) => {
        openGroupPopoverFor(groupId);
      },
      onOpenInSplit: (tabId) => {
        openTabInSplit(tabId);
      },
      onOpenFileLocation: (tabId) => {
        void openTabFileLocation(tabId);
      },
      onSendToDevice: (tabId, deviceId) => {
        void sendTabToDevice(tabId, deviceId);
      },
      onQuickShareQr: (tabId) => {
        void quickShareTabQr(tabId);
      },
      onOpenShareDevices: () => {
        void shareDevicesUI?.openDevices(true);
      },
      onCloseTab: (tabId) => {
        void closeTab(tabId);
      },
      onCloseOtherTabs: (tabId) => {
        void closeOtherTabs(tabId);
      }
    };
  }
  function openTabContextMenuFor(tabId, x, y) {
    const tab = state.tabs.find((item) => item.id === tabId && !item.closed);
    if (!tab || !tabGroupUI) {
      return;
    }
    closeTabsMenu();
    closeNewDocumentMenu();
    tabGroupUI.closeGroupPopover();
    const groupId = findGroup(tab.groupId) ? tab.groupId ?? null : null;
    tabGroupUI.openTabContextMenu(
      x,
      y,
      {
        tabId,
        tabName: tab.fileName,
        groupId,
        groups: state.tabGroups,
        hasOtherTabs: state.tabs.some((item) => !item.closed && item.id !== tabId),
        shareEnabled: isSharePluginEnabled(),
        shareDevices: shareStatus?.devices ?? []
      },
      tabContextMenuCallbacks()
    );
  }
  function isSharePluginEnabled() {
    return state.plugins.some(
      (plugin) => plugin.manifest.id === SHARE_PLUGIN_ID && plugin.enabled
    );
  }
  async function installShareUpdatedListener() {
    await listen("visor://share-updated", () => {
      if (isSharePluginEnabled()) {
        void refreshShareStatus();
      }
    });
    await listen("visor://share-received", (payload) => {
      if (!isSharePluginEnabled()) {
        return;
      }
      const name = payload?.path ? baseName(payload.path) : "Documento";
      const from = payload?.deviceName ? ` desde «${payload.deviceName}»` : "";
      notify(`«${name}» recibido${from}.`, "success");
    });
    await listen("visor://share-note", (note) => {
      if (!isSharePluginEnabled() || !note?.text) {
        return;
      }
      const preview = note.text.length > 64 ? `${note.text.slice(0, 64)}…` : note.text;
      const from = note.fromDevice ? ` desde «${note.fromDevice}»` : "";
      notify(`Texto recibido${from}: ${preview}`, "info");
      void refreshShareNotes();
    });
  }
  async function refreshShareNotes() {
    if (!hasTauri() || !isSharePluginEnabled()) {
      return;
    }
    try {
      const notes = await invoke("share_get_notes");
      shareDevicesUI?.refreshNotes(notes);
    } catch (error) {
      console.warn("No se pudieron actualizar las notas rápidas", error);
    }
  }
  async function refreshShareStatus() {
    if (!hasTauri() || !isSharePluginEnabled()) {
      return;
    }
    try {
      const [next, notes] = await Promise.all([
        invoke("share_get_status"),
        invoke("share_get_notes").catch(() => [])
      ]);
      shareStatus = next;
      shareDevicesUI?.refresh(next);
      shareDevicesUI?.refreshNotes(notes);
    } catch (error) {
      console.warn("No se pudo actualizar el estado de dispositivos", error);
    }
  }
  function buildCommandPaletteData() {
    const openTabs = state.tabs.filter((tab) => !tab.closed);
    const openPaths = new Set(openTabs.map((tab) => pathKey(tab.filePath)));
    const tabs = openTabs.map((tab) => {
      const group = findGroup(tab.groupId);
      return {
        id: tab.id,
        fileName: tab.fileName,
        filePath: tab.filePath,
        extension: tab.extension,
        active: tab.id === state.activeTabId,
        dirty: tab.dirty,
        groupTitle: group ? group.title.trim() || "Grupo sin nombre" : void 0,
        groupColor: group?.color,
        groupCollapsed: group?.collapsed
      };
    });
    const groups = state.tabGroups.map((group) => ({
      id: group.id,
      title: group.title.trim() || "Grupo sin nombre",
      color: group.color,
      collapsed: group.collapsed,
      tabCount: openTabs.filter((tab) => tab.groupId === group.id).length
    })).filter((group) => group.tabCount > 0);
    const recent = state.recent.filter((filePath) => !openPaths.has(pathKey(filePath))).map((filePath) => ({
      filePath,
      fileName: baseName(filePath),
      extension: extensionOf(filePath)
    }));
    const actions = [
      { id: "open-file", label: "Abrir documento…", shortcut: "Ctrl+O", keywords: "archivo abrir open" },
      { id: "new-doc", label: "Crear documento nuevo…", shortcut: "Ctrl+N", keywords: "nuevo crear markdown word excel" },
      { id: "plugins", label: "Gestionar plugins…", shortcut: "Ctrl+Shift+P", keywords: "extensiones instalar" },
      {
        id: "toggle-theme",
        label: state.effectiveTheme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro",
        keywords: "tema claro oscuro dark light"
      }
    ];
    if (activeTab()) {
      actions.push({
        id: "group-active-tab",
        label: "Agrupar o editar grupo de la pestaña activa",
        shortcut: "Alt+G",
        keywords: "grupo pestaña chrome"
      });
    }
    if (state.tabs.filter((tab) => !tab.closed).length >= 2) {
      actions.push({
        id: "toggle-split",
        label: isSplitActive() ? "Cerrar vista dividida" : "Activar vista dividida",
        shortcut: "Ctrl+\\",
        keywords: "dividir split dos documentos lado paralelo comparar"
      });
    }
    if (isSplitActive()) {
      actions.push({
        id: "swap-split",
        label: "Intercambiar paneles en vista dividida",
        keywords: "intercambiar swap izquierda derecha split dividir"
      });
    }
    if (isSharePluginEnabled()) {
      actions.push({
        id: "devices",
        label: "Dispositivos emparejados y texto rápido…",
        keywords: "movil qr compartir portapapeles enviar"
      });
    }
    return { tabs, groups, recent, actions };
  }
  function runPaletteAction(actionId) {
    if (actionId === "open-file") {
      void openFileDialog();
    } else if (actionId === "new-doc") {
      openNewDocumentMenu(newTabBtn);
    } else if (actionId === "plugins") {
      pluginManager?.open();
    } else if (actionId === "toggle-theme") {
      const next = state.effectiveTheme === "dark" ? "light" : "dark";
      applyTheme(next, true);
      saveStateSoon();
    } else if (actionId === "group-active-tab") {
      groupActiveTabShortcut();
    } else if (actionId === "toggle-split") {
      toggleSplitView();
    } else if (actionId === "swap-split") {
      swapSplitPanes();
    } else if (actionId === "devices") {
      void shareDevicesUI?.openDevices(false);
    }
  }
  async function syncSharePluginState() {
    const enabled = isSharePluginEnabled();
    devicesBtn.hidden = !enabled;
    if (!enabled) {
      shareDevicesUI?.close();
      shareStatus = null;
      if (hasTauri()) {
        void invoke("share_stop_server").catch(() => {
        });
      }
      return;
    }
    await refreshShareStatus();
  }
  async function sendTabToDevice(tabId, deviceId) {
    const tab = state.tabs.find((item) => item.id === tabId && !item.closed);
    if (!tab) {
      return;
    }
    try {
      const res = await invoke("share_send_file", { deviceId, filePath: tab.filePath });
      if (res.online) {
        notify(`«${tab.fileName}» enviado a «${res.deviceName}».`, "success");
      } else {
        notify(
          `«${tab.fileName}» listo para «${res.deviceName}». Abre el enlace en tu dispositivo para descargarlo.`,
          "info"
        );
      }
      void refreshShareStatus();
    } catch (error) {
      notify(`No se pudo enviar el archivo: ${errorMessage(error)}`, "error");
    }
  }
  async function quickShareTabQr(tabId) {
    const tab = state.tabs.find((item) => item.id === tabId && !item.closed);
    if (!tab) {
      return;
    }
    try {
      const qr = await invoke("share_quick_qr", { filePath: tab.filePath });
      shareDevicesUI?.openQuickQr(qr);
      void refreshShareStatus();
    } catch (error) {
      notify(`No se pudo generar el QR rápido: ${errorMessage(error)}`, "error");
    }
  }
  async function openTabFileLocation(tabId) {
    const tab = state.tabs.find((item) => item.id === tabId && !item.closed);
    if (!tab) {
      return;
    }
    try {
      await invoke("open_file_location", { path: tab.filePath });
    } catch (error) {
      notify(`No se pudo abrir la ubicación: ${errorMessage(error)}`, "error");
    }
  }
  function addTabToNewGroup(tabId) {
    const group = createGroupWithTab(state.tabs, state.tabGroups, tabId);
    if (!group) {
      return;
    }
    commitTabGroupsChange();
    openGroupPopoverFor(group.id);
  }
  function groupActiveTabShortcut() {
    const tab = activeTab();
    if (!tab) {
      return;
    }
    const group = findGroup(tab.groupId);
    if (group) {
      if (tabGroupUI?.getOpenPopoverGroupId() === group.id) {
        tabGroupUI.closeGroupPopover(true);
      } else {
        openGroupPopoverFor(group.id);
      }
      return;
    }
    addTabToNewGroup(tab.id);
  }
  async function closeGroup(groupId) {
    const tabs = getGroupTabs(state.tabs, groupId).filter((tab) => !tab.closed);
    if (tabs.length === 0) {
      commitTabGroupsChange();
      return;
    }
    const active = activeTab();
    if (active?.groupId === groupId) {
      const fallback = nearestTabOutsideGroup(groupId);
      if (fallback) {
        activateTab(fallback.id);
      }
    }
    for (const tab of tabs) {
      await closeTab(tab.id);
      if (!tab.closed) {
        break;
      }
    }
  }
  async function closeOtherTabs(tabId) {
    const others = state.tabs.filter((tab) => !tab.closed && tab.id !== tabId);
    if (state.tabs.some((tab) => tab.id === tabId && !tab.closed)) {
      activateTab(tabId);
    }
    for (const tab of others) {
      await closeTab(tab.id);
      if (!tab.closed) {
        break;
      }
    }
  }
  function scrollElementIntoTabs(element) {
    const tabsRect = tabsEl.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    const left = rect.left - tabsRect.left + tabsEl.scrollLeft;
    const right = left + rect.width;
    if (left < tabsEl.scrollLeft) {
      tabsEl.scrollLeft = Math.max(0, left);
    } else if (right > tabsEl.scrollLeft + tabsEl.clientWidth) {
      tabsEl.scrollLeft = Math.max(0, right - tabsEl.clientWidth);
    }
  }
  function wireTabsNavigation() {
    titlebarEl.addEventListener("wheel", onTabsWheel, { passive: false });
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
    const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? tabsEl.clientWidth : 1;
    const delta = (Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? -event.deltaY : event.deltaX) * unit;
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
    if (tabsScrollFrame) {
      cancelAnimationFrame(tabsScrollFrame);
      tabsScrollFrame = 0;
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
    tabGroupUI?.closeAll();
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
      const group = findGroup(tab.groupId);
      const groupName = group ? group.title.trim() || "Sin nombre" : "";
      const groupBadge = group ? `<span class="uv-tabs-menu-group-badge" data-group-color="${escapeAttr(group.color)}" title="${escapeAttr(`Grupo: ${groupName}${group.collapsed ? " (contraído)" : ""}`)}"><span class="uv-tabs-menu-group-dot"></span>${group.title.trim() ? `<span class="uv-tabs-menu-group-name">${escapeHtml(group.title.trim())}</span>` : ""}</span>` : "";
      return `<div class="uv-tabs-menu-row${active ? " active" : ""}" role="menuitem" data-tab-id="${escapeAttr(tab.id)}" tabindex="${active ? "0" : "-1"}" aria-current="${active ? "true" : "false"}" title="${escapeAttr(tab.filePath)}">
        <span class="uv-tabs-menu-icon ${fileKindClass(tab.extension)}">${fileIconSvg(tab.extension)}</span>
        <span class="uv-tabs-menu-info">
          <span class="uv-tabs-menu-name">
            <span class="uv-tabs-menu-name-text">${escapeHtml(tab.fileName)}</span>
            ${tab.dirty ? '<span class="uv-tabs-menu-dirty" title="Cambios sin guardar"></span>' : ""}
            ${groupBadge}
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
    tabGroupUI?.closeAll();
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
    const openTabs = state.tabs.filter((tab2) => !tab2.closed);
    const groupHeader = target.closest(".uv-tab-group-header");
    if (groupHeader) {
      const groupId = groupHeader.dataset.groupId;
      if (!groupId || !findGroup(groupId)) {
        return;
      }
      if (!openTabs.some((tab2) => tab2.groupId !== groupId)) {
        return;
      }
      startTabDragCandidate(event, "group", "", groupId, groupHeader);
      return;
    }
    if (target.closest(".uv-tab-close") || target.closest("button")) {
      return;
    }
    const tabEl = target.closest(".uv-tab");
    const tabId = tabEl?.dataset.tabId;
    if (!tabEl || !tabId) {
      return;
    }
    const tab = openTabs.find((item) => item.id === tabId);
    if (openTabs.length < 2 && !findGroup(tab?.groupId)) {
      return;
    }
    startTabDragCandidate(event, "tab", tabId, findGroup(tab?.groupId)?.id ?? null, tabEl);
  }
  function startTabDragCandidate(event, kind, tabId, groupId, element) {
    closeTabsMenu();
    tabDrag = {
      kind,
      tabId,
      groupId,
      tabEl: element,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      pointerX: event.clientX,
      started: false,
      dropIndex: 0,
      targetGroupId: groupId,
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
  function draggedGroupElements(groupId) {
    return Array.from(
      tabsEl.querySelectorAll(".uv-tab-group-header, .uv-tab")
    ).filter((element) => element.dataset.groupId === groupId);
  }
  function beginTabDrag(drag) {
    drag.started = true;
    tabGroupUI?.closeAll();
    if (drag.kind === "group" && drag.groupId) {
      drag.tabEl.classList.add("uv-tab-group-dragging");
      for (const element of draggedGroupElements(drag.groupId)) {
        if (element.classList.contains("uv-tab")) {
          element.classList.add("uv-tab-dragging");
        }
      }
    } else {
      drag.tabEl.classList.add("uv-tab-dragging");
    }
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
  function visibleDropSlots(excluded) {
    const slots = [];
    for (const element of tabsEl.querySelectorAll(".uv-tab, .uv-tab-group-header")) {
      if (element.hidden || element.getClientRects().length === 0) {
        continue;
      }
      const isHeader = element.classList.contains("uv-tab-group-header");
      const slot = {
        element,
        rect: element.getBoundingClientRect(),
        tabId: isHeader ? null : element.dataset.tabId ?? null,
        groupId: element.dataset.groupId && findGroup(element.dataset.groupId) ? element.dataset.groupId : null,
        isHeader
      };
      if (!excluded(slot)) {
        slots.push(slot);
      }
    }
    return slots;
  }
  function openIndexForSlot(slot, others) {
    if (!slot) {
      return others.length;
    }
    if (slot.isHeader) {
      const index2 = others.findIndex((tab) => tab.groupId === slot.groupId);
      return index2 >= 0 ? index2 : others.length;
    }
    const index = others.findIndex((tab) => tab.id === slot.tabId);
    return index >= 0 ? index : others.length;
  }
  function updateTabDropIndicator() {
    const drag = tabDrag;
    if (!drag?.started || !drag.indicator) {
      return;
    }
    const openTabs = state.tabs.filter((tab) => !tab.closed);
    const draggedGroupId = drag.kind === "group" ? drag.groupId : null;
    const others = openTabs.filter(
      (tab) => drag.kind === "group" ? tab.groupId !== draggedGroupId : tab.id !== drag.tabId
    );
    const slots = visibleDropSlots(
      (slot) => drag.kind === "group" ? slot.groupId === draggedGroupId : slot.tabId === drag.tabId || // Cabecera de un grupo cuyo único miembro es la pestaña arrastrada.
      slot.isHeader && !others.some((tab) => tab.groupId === slot.groupId)
    );
    let insertion = slots.length;
    for (let index = 0; index < slots.length; index += 1) {
      const rect = slots[index].rect;
      if (drag.pointerX < rect.left + rect.width / 2) {
        insertion = index;
        break;
      }
    }
    let targetGroupId = null;
    const left = slots[insertion - 1];
    const right = slots[insertion];
    if (drag.kind === "group") {
      const insideGroupId = left && right && left.groupId && left.groupId === right.groupId && !right.isHeader ? left.groupId : null;
      if (insideGroupId) {
        const blockStart = slots.findIndex((slot) => slot.groupId === insideGroupId);
        let blockEnd = blockStart;
        while (slots[blockEnd + 1]?.groupId === insideGroupId) {
          blockEnd += 1;
        }
        const startX = slots[blockStart].rect.left;
        const endX = slots[blockEnd].rect.right;
        insertion = Math.abs(drag.pointerX - startX) <= Math.abs(endX - drag.pointerX) ? blockStart : blockEnd + 1;
      }
    } else {
      const leftGroup = left?.groupId ? findGroup(left.groupId) : null;
      if (right && !right.isHeader && right.groupId && left?.groupId === right.groupId) {
        targetGroupId = right.groupId;
      } else if (left && !left.isHeader && leftGroup && !leftGroup.collapsed) {
        targetGroupId = drag.pointerX < left.rect.right - 4 ? leftGroup.id : null;
      } else if (left?.isHeader && leftGroup && !leftGroup.collapsed) {
        targetGroupId = leftGroup.id;
      }
    }
    drag.dropIndex = openIndexForSlot(slots[insertion], others);
    drag.targetGroupId = targetGroupId;
    let lineX;
    if (slots.length === 0) {
      lineX = tabsEl.getBoundingClientRect().left + 8;
    } else if (insertion >= slots.length) {
      lineX = slots[slots.length - 1].rect.right;
    } else {
      lineX = slots[insertion].rect.left;
    }
    const target = targetGroupId ? findGroup(targetGroupId) : null;
    if (target) {
      drag.indicator.dataset.groupColor = target.color;
    } else {
      delete drag.indicator.dataset.groupColor;
    }
    drag.indicator.classList.toggle("uv-tab-drop-in-group", target !== null);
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
      drag.tabEl.classList.remove("uv-tab-dragging", "uv-tab-group-dragging");
      if (drag.kind === "group" && drag.groupId) {
        for (const element of draggedGroupElements(drag.groupId)) {
          element.classList.remove("uv-tab-dragging");
        }
      }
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
    let changed = false;
    if (drag.kind === "group") {
      if (drag.groupId && findGroup(drag.groupId)) {
        changed = moveGroupBlock(state.tabs, state.tabGroups, drag.groupId, drag.dropIndex);
      }
    } else if (state.tabs.some((item) => item.id === drag.tabId && !item.closed)) {
      changed = moveTabWithGroups(
        state.tabs,
        state.tabGroups,
        drag.tabId,
        drag.dropIndex,
        drag.targetGroupId
      );
    }
    if (!changed) {
      return;
    }
    commitTabGroupsChange();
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
    if (tabGroupsRestored) {
      writeLocalStorage(
        STORAGE_TAB_GROUPS,
        JSON.stringify(serializeTabGroups(state.tabs, state.tabGroups))
      );
    }
    const active = activeTab();
    if (active) {
      writeLocalStorage(STORAGE_ACTIVE_TAB, active.filePath);
    } else {
      removeLocalStorage(STORAGE_ACTIVE_TAB);
    }
  }
  function readCachedTabGroups() {
    const empty = { tabGroups: [], tabGroupMap: {} };
    const raw = readLocalStorage(STORAGE_TAB_GROUPS);
    if (!raw) {
      return empty;
    }
    try {
      const parsed = JSON.parse(raw);
      const normalized = normalizeAppState({
        tabGroups: parsed.tabGroups,
        tabGroupMap: parsed.tabGroupMap
      });
      return { tabGroups: normalized.tabGroups, tabGroupMap: normalized.tabGroupMap };
    } catch {
      return empty;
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
    const windowTheme = mode === "system" ? "system" : mode;
    if (hasTauri() && windowTheme !== lastWindowTheme) {
      lastWindowTheme = windowTheme;
      void invoke("set_window_theme", { theme: windowTheme }).catch(() => {
        lastWindowTheme = null;
      });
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
      state.lastTabs = appState.lastTabs.slice(0, SESSION_TABS);
      state.savedTabGroups = appState.tabGroups;
      state.savedTabGroupMap = appState.tabGroupMap;
      applyTheme(state.theme, false);
      renderWelcomeView();
    } catch (error) {
      if (hasTauri()) {
        console.warn("No se pudo cargar el estado de la aplicación", error);
      }
      const cached = readCachedTabGroups();
      state.savedTabGroups = cached.tabGroups;
      state.savedTabGroupMap = cached.tabGroupMap;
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
    const lastTabs = state.tabs.filter((tab) => !tab.closed).map((tab) => tab.filePath).slice(0, SESSION_TABS);
    const { tabGroups, tabGroupMap } = tabGroupsRestored ? serializeTabGroups(state.tabs, state.tabGroups) : { tabGroups: state.savedTabGroups, tabGroupMap: state.savedTabGroupMap };
    cacheSessionLocally();
    try {
      await invoke("save_app_state", {
        state: {
          theme: state.theme,
          recent_files: recentFiles,
          last_tabs: lastTabs,
          tab_groups: tabGroups,
          tab_group_map: tabGroupMap
        }
      });
    } catch (firstError) {
      try {
        await invoke("save_app_state", {
          state: { theme: state.theme, recentFiles, lastTabs, tabGroups, tabGroupMap }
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
      ...lastTabs.slice(0, Math.max(0, SESSION_TABS - launch.length)),
      ...launch
    ]);
    if (startupPaths.length === 0) {
      tabGroupsRestored = true;
      return;
    }
    const preferredActivePath = launch.length > 0 ? launch[launch.length - 1] : readLocalStorage(STORAGE_ACTIVE_TAB) ?? void 0;
    await openPathsDeferred(startupPaths, { preferredActivePath, quiet: true });
    restoreSessionTabGroups();
  }
  function restoreSessionTabGroups() {
    state.tabGroups = restoreTabGroups(
      state.tabs,
      state.savedTabGroups,
      state.savedTabGroupMap,
      samePath
    );
    tabGroupsRestored = true;
    revealedTabId = null;
    renderTabBar();
    saveStateSoon();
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
  function isSplitActive() {
    if (!state.splitLeftTabId || !state.splitRightTabId) {
      return false;
    }
    if (state.splitLeftTabId === state.splitRightTabId) {
      return false;
    }
    const hasLeft = state.tabs.some((tab) => !tab.closed && tab.id === state.splitLeftTabId);
    const hasRight = state.tabs.some((tab) => !tab.closed && tab.id === state.splitRightTabId);
    return hasLeft && hasRight;
  }
  function clampSplitRatio(value) {
    if (!Number.isFinite(value)) {
      return 0.5;
    }
    return Math.max(0.2, Math.min(0.8, value));
  }
  function loadSavedSplitRatio() {
    try {
      const raw = window.localStorage.getItem(STORAGE_SPLIT_RATIO);
      if (raw) {
        return clampSplitRatio(Number.parseFloat(raw));
      }
    } catch {
    }
    return 0.5;
  }
  function saveSplitRatio(ratio) {
    try {
      window.localStorage.setItem(STORAGE_SPLIT_RATIO, ratio.toFixed(4));
    } catch {
    }
  }
  var splitResizeRaf = 0;
  function notifyPluginsResize() {
    if (splitResizeRaf) {
      cancelAnimationFrame(splitResizeRaf);
    }
    splitResizeRaf = requestAnimationFrame(() => {
      splitResizeRaf = 0;
      window.dispatchEvent(new Event("resize"));
    });
  }
  function ensureSplitPaneHeader(tab, side) {
    let header = tab.pane.querySelector(":scope > .uv-split-pane-header");
    if (!header) {
      header = document.createElement("div");
      header.className = "uv-split-pane-header";
      tab.pane.prepend(header);
    }
    header.dataset.splitSide = side;
    header.dataset.tabId = tab.id;
    const dirtyText = tab.dirty ? " •" : "";
    const swapTitle = "Intercambiar paneles";
    const closeTitle = "Cerrar vista dividida (mantiene las pestañas abiertas)";
    header.innerHTML = `
    <span class="uv-split-pane-icon ${fileKindClass(tab.extension)}">${fileIconSvg(tab.extension)}</span>
    <span class="uv-split-pane-title" title="${escapeAttr(tab.filePath)}">${escapeHtml(tab.fileName)}${dirtyText}</span>
    <span class="uv-split-pane-actions">
      <button type="button" class="uv-split-pane-btn" data-split-action="swap" title="${escapeAttr(swapTitle)}" aria-label="${escapeAttr(swapTitle)}">${icons.swap}</button>
      <button type="button" class="uv-split-pane-btn" data-split-action="close" title="${escapeAttr(closeTitle)}" aria-label="${escapeAttr(closeTitle)}">${icons.close}</button>
    </span>`;
  }
  function syncSplitLayout(triggerResize = false) {
    const openCount = state.tabs.filter((tab) => !tab.closed).length;
    const split = isSplitActive();
    if (!split) {
      state.splitLeftTabId = null;
      state.splitRightTabId = null;
    }
    const wasSplit = panesEl.classList.contains("uv-split-active");
    panesEl.classList.toggle("uv-split-active", split);
    splitDividerEl.hidden = !split;
    if (split) {
      panesEl.style.setProperty("--uv-split-ratio", `${(state.splitRatio * 100).toFixed(2)}%`);
    } else {
      panesEl.style.removeProperty("--uv-split-ratio");
    }
    for (const tab of state.tabs) {
      if (tab.closed) {
        continue;
      }
      const isLeft = split && tab.id === state.splitLeftTabId;
      const isRight = split && tab.id === state.splitRightTabId;
      const isActive = tab.id === state.activeTabId;
      tab.pane.classList.toggle("uv-split-left", isLeft);
      tab.pane.classList.toggle("uv-split-right", isRight);
      tab.pane.classList.toggle("uv-split-focused", split && isActive && (isLeft || isRight));
      tab.pane.classList.toggle("active", split ? isLeft || isRight : isActive);
      if (isLeft) {
        ensureSplitPaneHeader(tab, "left");
      } else if (isRight) {
        ensureSplitPaneHeader(tab, "right");
      }
    }
    splitBtn.disabled = !split && openCount < 2;
    splitBtn.setAttribute("aria-pressed", String(split));
    splitBtn.title = split ? "Cerrar vista dividida (Ctrl+\\)" : openCount < 2 ? "Vista dividida (abre al menos dos documentos)" : "Vista dividida (Ctrl+\\)";
    if (triggerResize || wasSplit !== split) {
      notifyPluginsResize();
    }
  }
  function wireSplitView() {
    state.splitRatio = loadSavedSplitRatio();
    panesEl.addEventListener(
      "pointerdown",
      (event) => {
        if (!isSplitActive()) {
          return;
        }
        const target = event.target;
        const actionBtn = target?.closest("[data-split-action]");
        if (actionBtn) {
          return;
        }
        const paneEl = target?.closest(".uv-tab-pane");
        const tabId = paneEl?.dataset.tabId;
        if (tabId && tabId !== state.activeTabId && (tabId === state.splitLeftTabId || tabId === state.splitRightTabId)) {
          activateTab(tabId);
        }
      },
      true
    );
    panesEl.addEventListener("click", (event) => {
      const target = event.target;
      const actionBtn = target?.closest("[data-split-action]");
      if (!actionBtn) {
        return;
      }
      const action = actionBtn.dataset.splitAction;
      if (action === "swap") {
        swapSplitPanes();
      } else if (action === "close") {
        const header = actionBtn.closest(".uv-split-pane-header");
        const closedTabId = header?.dataset.tabId ?? null;
        const keepId = closedTabId === state.splitLeftTabId ? state.splitRightTabId : closedTabId === state.splitRightTabId ? state.splitLeftTabId : state.activeTabId;
        closeSplitView(keepId);
      }
    });
    splitDividerEl.addEventListener("dblclick", () => {
      state.splitRatio = 0.5;
      saveSplitRatio(state.splitRatio);
      syncSplitLayout(true);
    });
    splitDividerEl.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !isSplitActive()) {
        return;
      }
      event.preventDefault();
      splitDividerEl.setPointerCapture(event.pointerId);
      splitDividerEl.classList.add("dragging");
      panesEl.classList.add("uv-split-resizing");
      const updateFromClientX = (clientX) => {
        const rect = panesEl.getBoundingClientRect();
        if (rect.width <= 0) {
          return;
        }
        state.splitRatio = clampSplitRatio((clientX - rect.left) / rect.width);
        panesEl.style.setProperty("--uv-split-ratio", `${(state.splitRatio * 100).toFixed(2)}%`);
      };
      const onMove = (moveEvent) => {
        updateFromClientX(moveEvent.clientX);
      };
      const onUp = (upEvent) => {
        splitDividerEl.removeEventListener("pointermove", onMove);
        splitDividerEl.removeEventListener("pointerup", onUp);
        splitDividerEl.removeEventListener("pointercancel", onUp);
        if (splitDividerEl.hasPointerCapture(upEvent.pointerId)) {
          splitDividerEl.releasePointerCapture(upEvent.pointerId);
        }
        splitDividerEl.classList.remove("dragging");
        panesEl.classList.remove("uv-split-resizing");
        saveSplitRatio(state.splitRatio);
        notifyPluginsResize();
      };
      splitDividerEl.addEventListener("pointermove", onMove);
      splitDividerEl.addEventListener("pointerup", onUp);
      splitDividerEl.addEventListener("pointercancel", onUp);
    });
  }
  function openTabInSplit(tabId) {
    const target = state.tabs.find((item) => item.id === tabId && !item.closed);
    if (!target) {
      return;
    }
    const openTabs = state.tabs.filter((item) => !item.closed);
    if (openTabs.length < 2) {
      notify("Abre al menos dos documentos para usar la vista dividida.", "info");
      return;
    }
    if (isSplitActive()) {
      if (tabId === state.splitLeftTabId || tabId === state.splitRightTabId) {
        activateTab(tabId);
        return;
      }
      state.splitRightTabId = tabId;
      if (state.splitLeftTabId === tabId) {
        const other = openTabs.find((item) => item.id !== tabId);
        state.splitLeftTabId = other?.id ?? null;
      }
    } else {
      const current = activeTab();
      if (current && current.id !== tabId) {
        state.splitLeftTabId = current.id;
        state.splitRightTabId = tabId;
      } else {
        const other = openTabs.find((item) => item.id !== tabId);
        if (!other) {
          return;
        }
        state.splitLeftTabId = tabId;
        state.splitRightTabId = other.id;
      }
    }
    const leftTab = state.tabs.find((item) => item.id === state.splitLeftTabId && !item.closed);
    const rightTab = state.tabs.find((item) => item.id === state.splitRightTabId && !item.closed);
    if (leftTab?.mode === "deferred") {
      void loadTab(leftTab);
    }
    if (rightTab?.mode === "deferred") {
      void loadTab(rightTab);
    }
    activateTab(tabId);
  }
  function toggleSplitView() {
    if (isSplitActive()) {
      closeSplitView();
      return;
    }
    const openTabs = state.tabs.filter((item) => !item.closed);
    if (openTabs.length < 2) {
      notify("Abre al menos dos documentos para usar la vista dividida.", "info");
      return;
    }
    const current = activeTab() ?? openTabs[0];
    const currentIndex = openTabs.indexOf(current);
    const companion = openTabs[currentIndex + 1] ?? openTabs[currentIndex - 1] ?? openTabs[0];
    if (!companion || companion.id === current.id) {
      return;
    }
    state.splitLeftTabId = current.id;
    state.splitRightTabId = companion.id;
    if (companion.mode === "deferred") {
      void loadTab(companion);
    }
    syncSplitLayout(true);
    renderTabBar();
  }
  function swapSplitPanes() {
    if (!isSplitActive()) {
      return;
    }
    const prevLeft = state.splitLeftTabId;
    state.splitLeftTabId = state.splitRightTabId;
    state.splitRightTabId = prevLeft;
    syncSplitLayout(true);
    renderTabBar();
  }
  function closeSplitView(keepTabId) {
    if (!isSplitActive()) {
      return;
    }
    const targetId = keepTabId && state.tabs.some((item) => !item.closed && item.id === keepTabId) ? keepTabId : state.activeTabId;
    state.splitLeftTabId = null;
    state.splitRightTabId = null;
    if (targetId) {
      activateTab(targetId);
    } else {
      syncSplitLayout(true);
      renderTabBar();
    }
  }
  function activateTab(tabId) {
    const tab = state.tabs.find((item) => item.id === tabId && !item.closed);
    if (!tab) {
      return;
    }
    const prevActiveId = state.activeTabId;
    if (isSplitActive() && tabId !== state.splitLeftTabId && tabId !== state.splitRightTabId) {
      if (prevActiveId === state.splitLeftTabId) {
        state.splitLeftTabId = tabId;
      } else {
        state.splitRightTabId = tabId;
      }
    }
    state.activeTabId = tabId;
    writeLocalStorage(STORAGE_ACTIVE_TAB, tab.filePath);
    const group = findGroup(tab.groupId);
    if (group?.collapsed && setGroupCollapsed(state.tabGroups, group.id, false)) {
      if (tabGroupUI?.getOpenPopoverGroupId() === group.id) {
        tabGroupUI.updateGroupPopover(group);
      }
      saveStateSoon();
    }
    syncSplitLayout();
    revealedTabId = null;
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
      window.requestAnimationFrame(() => {
        window.setTimeout(callback, 400);
      });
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
    const openTabs = state.tabs.filter((tab) => !tab.closed);
    const groupOf = (tab) => tab ? findGroup(tab.groupId) : null;
    const parts = [];
    openTabs.forEach((tab, index) => {
      const group = groupOf(tab);
      const prevGroup = groupOf(openTabs[index - 1]);
      const nextGroup = groupOf(openTabs[index + 1]);
      const isFirst = group !== null && prevGroup?.id !== group.id;
      const isLast = group !== null && nextGroup?.id !== group.id;
      if (group && isFirst) {
        parts.push(renderGroupHeader(group, openTabs));
      }
      const active = tab.id === state.activeTabId;
      const splitVisible = !active && isSplitActive() && (tab.id === state.splitLeftTabId || tab.id === state.splitRightTabId);
      const dirtyMark = tab.dirty ? '<span class="uv-tab-dirty" title="Cambios sin guardar">•</span>' : "";
      const modeClass = tab.mode === "loading" ? " uv-tab-loading" : tab.mode === "deferred" ? " uv-tab-deferred" : "";
      let groupClass = "";
      let groupAttrs = "";
      let hiddenAttr = "";
      if (group) {
        groupClass = " uv-tab-grouped" + (isFirst ? " uv-tab-group-first" : "") + (isLast ? " uv-tab-group-last" : "") + (group.collapsed ? " uv-tab-group-collapsed" : "");
        groupAttrs = ` data-group-id="${escapeAttr(group.id)}" data-group-color="${escapeAttr(group.color)}"`;
        hiddenAttr = group.collapsed ? " hidden" : "";
      }
      const tooltip = group ? `${tab.filePath}
Grupo: ${group.title.trim() || "Sin nombre"}` : tab.filePath;
      parts.push(`<div class="uv-tab${active ? " active" : ""}${splitVisible ? " uv-tab-split-visible" : ""}${modeClass}${groupClass}" role="tab" aria-selected="${active}" aria-busy="${tab.mode === "loading"}" tabindex="${active ? "0" : "-1"}" data-tab-id="${escapeAttr(tab.id)}"${groupAttrs}${hiddenAttr} title="${escapeAttr(tooltip)}">
        <span class="uv-tab-icon ${fileKindClass(tab.extension)}">${fileIconSvg(tab.extension)}</span>
        <span class="uv-tab-title">${escapeHtml(tab.fileName)}</span>
        ${dirtyMark}
        <button type="button" class="uv-tab-close" title="Cerrar pestaña (Ctrl+W)" aria-label="Cerrar ${escapeAttr(tab.fileName)}">${icons.close}</button>
      </div>`);
    });
    const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusedGroupId = activeEl && tabsEl.contains(activeEl) ? activeEl.closest(".uv-tab-group-header")?.dataset.groupId ?? null : null;
    const focusedTabId = !focusedGroupId && activeEl && tabsEl.contains(activeEl) ? activeEl.closest(".uv-tab")?.dataset.tabId ?? null : null;
    const scrolled = tabsEl.scrollLeft;
    tabsEl.innerHTML = parts.join("");
    tabsEl.scrollLeft = scrolled;
    if (focusedGroupId) {
      findGroupHeaderEl(focusedGroupId)?.focus({ preventScroll: true });
    } else if (focusedTabId) {
      tabsEl.querySelector(`.uv-tab[data-tab-id="${focusedTabId}"]`)?.focus({ preventScroll: true });
    }
    if (state.activeTabId !== revealedTabId) {
      revealedTabId = state.activeTabId;
      scrollActiveTabIntoView();
    }
    updateTabsOverflow();
    syncSplitLayout();
    refreshTabsMenuIfOpen();
  }
  function renderGroupHeader(group, openTabs) {
    const members = openTabs.filter((tab) => tab.groupId === group.id);
    const count = members.length;
    const title = group.title.trim();
    const hasActive = members.some((tab) => tab.id === state.activeTabId);
    const classes = "uv-tab-group-header" + (title ? "" : " untitled") + (group.collapsed ? " collapsed" : "") + (hasActive ? " has-active" : "");
    const name = title || "Grupo sin nombre";
    const countLabel = count === 1 ? "1 pestaña" : `${count} pestañas`;
    const action = group.collapsed ? "expandir" : "contraer";
    const activeHint = hasActive && group.collapsed ? " (contiene la pestaña activa)" : "";
    const label = `${name} — ${countLabel}${activeHint}. Clic para ${action}; doble clic o clic derecho para editar (Alt+G)`;
    const activeDot = hasActive && group.collapsed ? '<span class="uv-tab-group-active-dot" aria-hidden="true"></span>' : "";
    return `<button type="button" class="${classes}" data-group-id="${escapeAttr(group.id)}" data-group-color="${escapeAttr(group.color)}" aria-expanded="${!group.collapsed}" title="${escapeAttr(label)}" aria-label="${escapeAttr(label)}">
        <span class="uv-tab-group-pill">${activeDot}${title ? `<span class="uv-tab-group-title">${escapeHtml(title)}</span>` : ""}${group.collapsed ? `<span class="uv-tab-group-count">${count}</span>` : ""}</span>
      </button>`;
  }
  function scrollActiveTabIntoView() {
    if (!state.activeTabId) {
      return;
    }
    const activeEl = tabsEl.querySelector(
      `.uv-tab[data-tab-id="${state.activeTabId}"]`
    );
    let targetEl = activeEl;
    if (!targetEl || targetEl.hidden || targetEl.getClientRects().length === 0) {
      const activeGroupId = activeTab()?.groupId ?? null;
      targetEl = activeGroupId ? findGroupHeaderEl(activeGroupId) : null;
    }
    if (!targetEl || targetEl.hidden || targetEl.getClientRects().length === 0) {
      return;
    }
    const tabsRect = tabsEl.getBoundingClientRect();
    const tabRect = targetEl.getBoundingClientRect();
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
    const posix = filePath.replace(/\\/g, "/").replace(/\/+$/, "");
    return /^(?:[a-z]:|\/\/)/i.test(posix) ? posix.toLowerCase() : posix;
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
      if (options.split) {
        openTabInSplit(existing.id);
      } else if (options.activate !== false) {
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
      if (options.split && state.tabs.filter((item) => !item.closed).length >= 2) {
        openTabInSplit(tab.id);
      } else if (options.activate !== false) {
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
      officeFonts: (families) => invoke("office_fonts", { families }),
      wordLayout: async (bytes, prefix) => new Uint8Array(await invokeBytes("word_layout", bytes, { prefix })),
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
      pickFolder: async (title) => invoke("open_folder_dialog", {
        title: title ?? null
      }),
      openFile: async (path, options) => {
        await openFile(path, { split: options?.split === true });
      },
      archive: createArchiveHostApi(() => tab.filePath),
      setDirty: (dirty) => setTabDirty(tab, dirty),
      setStatus: (items) => setTabStatus(tab, items),
      notify: (message, level) => notify(message, level ?? "info"),
      invokeBackend: (method, params) => invoke("invoke_plugin_backend", {
        pluginId: plugin.manifest.id,
        method,
        params: params ?? null
      }),
      nativePdf: isLinuxHost() && hasTauri() ? nativePdfRenderer : void 0
    });
  }
  function createArchiveHostApi(getDefaultArchivePath) {
    return {
      list: (archivePath) => invoke("archive_list", { path: archivePath ?? getDefaultArchivePath() }),
      extractEntryTemp: (entryPath, archivePath) => invoke("archive_extract_entry_temp", {
        archivePath: archivePath ?? getDefaultArchivePath(),
        entryPath
      }),
      extractEntryTo: (entryPath, destPath, archivePath) => invoke("archive_extract_entry_to", {
        archivePath: archivePath ?? getDefaultArchivePath(),
        entryPath,
        destPath
      }),
      extractAll: (destDir, archivePath) => invoke("archive_extract_all", {
        archivePath: archivePath ?? getDefaultArchivePath(),
        destDir
      })
    };
  }
  var nativePdfRenderer = {
    open: (bytes) => invokeBytes("pdf_native_open", bytes),
    render: async (id, pageIndex, rotation, width, height) => {
      const raw = await invoke("pdf_native_render", { id, page: pageIndex, rotation, width, height });
      return new Uint8ClampedArray(raw);
    },
    close: (id) => {
      void invoke("pdf_native_close", { id }).catch(() => void 0);
    }
  };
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
    const textReady = state.plugins.some((plugin) => plugin.enabled && plugin.manifest.extensions.includes("txt"));
    const actions = disabledPlugin ? `<button type="button" class="uv-btn uv-btn-primary" data-action="enable">${icons.check}<span>Activar «${escapeHtml(disabledPlugin.manifest.name)}»</span></button>
       <button type="button" class="uv-btn" data-action="plugins">${icons.plugins}<span>Instalar plugin…</span></button>
       <button type="button" class="uv-btn uv-btn-ghost" data-action="close">Cerrar pestaña</button>` : `<button type="button" class="uv-btn uv-btn-primary" data-action="plugins">${icons.plugins}<span>Instalar plugin…</span></button>
       <button type="button" class="uv-btn uv-btn-ghost" data-action="close">Cerrar pestaña</button>`;
    tab.pane.innerHTML = `
    <div class="uv-state-view uv-unsupported">
      <div class="uv-state-icon ${fileKindClass(extension)}">${fileIconSvg(extension)}</div>
      <span class="uv-state-eyebrow">${escapeHtml(tab.fileName)}</span>
      <h2>Extensión no soportada</h2>
      <p>Ningún plugin activo puede abrir archivos <strong>${escapeHtml(extensionLabel(extension))}</strong>${textReady && !disabledPlugin ? ", y su contenido no es texto" : ""}.</p>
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
      if (pruneEmptyGroups(state.tabs, state.tabGroups)) {
        const popoverGroupId = tabGroupUI?.getOpenPopoverGroupId() ?? null;
        if (popoverGroupId && !findGroup(popoverGroupId)) {
          tabGroupUI?.closeGroupPopover();
        }
      }
      const wasInSplit = state.splitLeftTabId === tabId || state.splitRightTabId === tabId;
      const otherSplitId = state.splitLeftTabId === tabId ? state.splitRightTabId : state.splitRightTabId === tabId ? state.splitLeftTabId : null;
      if (wasInSplit) {
        state.splitLeftTabId = null;
        state.splitRightTabId = null;
      }
      if (state.activeTabId === tabId) {
        state.activeTabId = null;
        const next = (otherSplitId ? state.tabs.find((item) => item.id === otherSplitId && !item.closed) : null) ?? state.tabs[Math.min(index, state.tabs.length - 1)];
        if (next) {
          activateTab(next.id);
        } else {
          syncSplitLayout(wasInSplit);
          updateWorkspaceVisibility();
          renderTabBar();
          updateStatusbar();
          updateSaveButton();
          updateTitle();
        }
      } else {
        syncSplitLayout(wasInSplit);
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
    await syncSharePluginState();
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
      void invoke("acknowledge_close_request").catch(() => void 0);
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
      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && (event.code === "KeyG" || event.key.toLowerCase() === "g")) {
        if (isAnyEditableFocused() || document.querySelector(".uv-modal-backdrop")) {
          return;
        }
        event.preventDefault();
        closeTabsMenu();
        closeNewDocumentMenu();
        groupActiveTabShortcut();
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
      if (!event.shiftKey && lower === "q") {
        event.preventDefault();
        if (hasTauri()) {
          void handleCloseRequested();
        }
        return;
      }
      if (newDocMenuOpen && !(!event.shiftKey && lower === "n")) {
        closeNewDocumentMenu();
      }
      if (!event.shiftKey && lower === "k") {
        const overlays = document.querySelectorAll(".uv-modal-backdrop");
        const onlyPalette = overlays.length === 1 && overlays[0]?.classList.contains("uv-palette-backdrop");
        if (overlays.length === 0 || onlyPalette) {
          event.preventDefault();
          closeTabsMenu();
          closeNewDocumentMenu();
          tabGroupUI?.closeAll();
          commandPalette?.toggle();
        }
        return;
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
      if (!event.shiftKey && (event.code === "Backslash" || key === "\\")) {
        event.preventDefault();
        toggleSplitView();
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
  function isAnyEditableFocused() {
    const element = document.activeElement;
    if (!element) {
      return false;
    }
    const tag = element.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "IFRAME" || element.isContentEditable;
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
