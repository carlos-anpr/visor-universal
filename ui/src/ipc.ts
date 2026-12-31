import type {
  AppState,
  FileMeta,
  InstalledPluginInfo,
  PluginManifest,
  TabGroup,
  ThemeMode
} from './types.js';
import { isTabGroupColor } from './tab-groups.js';
import { baseName, extensionOf, normalizeExtension } from './util.js';

type RawRecord = Record<string, unknown>;

function isRecord(value: unknown): value is RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function hasTauri(): boolean {
  return typeof window.__TAURI__?.core?.invoke === 'function';
}

/** Invoca un comando IPC de Rust expuesto por Tauri v2. */
export async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const api = window.__TAURI__?.core?.invoke;
  if (typeof api !== 'function') {
    throw new Error(
      'La API de escritorio de Tauri no está disponible. Abre Visor Universal desde la aplicación de escritorio.'
    );
  }
  return api<T>(command, args);
}

/** Invoca un comando enviando `body` como bytes en crudo (sin pasar por JSON). */
export async function invokeBytes<T>(command: string, body: Uint8Array, headers?: Record<string, string>): Promise<T> {
  const api = window.__TAURI__?.core?.invoke as
    | ((command: string, args?: unknown, options?: unknown) => Promise<T>)
    | undefined;
  if (typeof api !== 'function') {
    throw new Error('La API de escritorio de Tauri no está disponible.');
  }
  return headers ? api(command, body, { headers }) : api(command, body);
}

/** Escucha un evento nativo de Tauri y entrega directamente su payload. */
export async function listen<T>(
  event: string,
  handler: (payload: T) => void
): Promise<() => void> {
  const api = window.__TAURI__?.event?.listen;
  if (typeof api !== 'function') {
    return () => {};
  }
  try {
    return await api<T>(event, (nativeEvent) => handler(nativeEvent.payload));
  } catch (error) {
    console.warn(`No se pudo escuchar el evento «${event}»`, error);
    return () => {};
  }
}

/** Convierte distintos formatos de respuesta binaria a Uint8Array. */
export function toUint8Array(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (Array.isArray(value) && value.every((item) => typeof item === 'number')) {
    return Uint8Array.from(value as number[]);
  }
  if (value && typeof value === 'object') {
    const candidate = value as {
      data?: unknown;
      buffer?: unknown;
      byteLength?: unknown;
      length?: unknown;
    };
    if (candidate.data !== undefined) {
      return toUint8Array(candidate.data);
    }
    if (candidate.buffer instanceof ArrayBuffer) {
      return new Uint8Array(candidate.buffer);
    }
    if (typeof candidate.byteLength === 'number') {
      try {
        return new Uint8Array(value as ArrayBuffer);
      } catch {
        // Se intenta la conversión tipo array más abajo.
      }
    }
    if (typeof candidate.length === 'number') {
      const items = Array.prototype.slice.call(value as ArrayLike<number>);
      if (items.every((item) => typeof item === 'number')) {
        return Uint8Array.from(items as number[]);
      }
    }
  }
  throw new Error('El host devolvió datos binarios en un formato no reconocido.');
}

/**
 * Convierte bytes a base64 por bloques de 32 KB para no desbordar la pila
 * de llamadas con documentos grandes (PDFs de 20+ MB).
 */
export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 32 * 1024;
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length));
    parts.push(String.fromCharCode.apply(null, chunk as unknown as number[]));
  }
  return btoa(parts.join(''));
}

export function errorMessage(error: unknown): string {
  if (typeof error === 'string') {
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

export function normalizePluginInfo(raw: unknown): InstalledPluginInfo {
  const record = isRecord(raw) ? raw : {};
  const manifestRecord = isRecord(record.manifest) ? record.manifest : {};

  const extensions = asStringArray(manifestRecord.extensions)
    .map(normalizeExtension)
    .filter((extension) => extension.length > 0);

  const rawKind = asString(manifestRecord.kind, 'viewer');
  const manifest: PluginManifest = {
    apiVersion: asString(
      manifestRecord.apiVersion,
      asString(manifestRecord.api_version, '1.0')
    ),
    id: asString(manifestRecord.id),
    kind: rawKind === 'extension' ? 'extension' : 'viewer',
    name: asString(manifestRecord.name, asString(manifestRecord.id, 'Plugin')),
    version: asString(manifestRecord.version, '0.0.0'),
    description: asString(manifestRecord.description),
    author: asString(manifestRecord.author),
    extensions,
    mimeTypes: asStringArray(manifestRecord.mimeTypes ?? manifestRecord.mime_types),
    entry: asString(manifestRecord.entry, 'viewer.js'),
    styles: asStringArray(manifestRecord.styles),
    capabilities: asStringArray(manifestRecord.capabilities),
    backend: (manifestRecord.backend ?? null) as PluginManifest['backend']
  };

  return {
    manifest,
    enabled: record.enabled !== false,
    installDir: asString(record.installDir, asString(record.install_dir)),
    bundled: record.bundled === true
  };
}

export function normalizeFileMeta(raw: unknown, fallbackPath: string): FileMeta {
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

export function fallbackFileMeta(filePath: string): FileMeta {
  return {
    path: filePath,
    name: baseName(filePath),
    extension: extensionOf(filePath),
    size: 0,
    modifiedMs: 0
  };
}

export function normalizeAppState(raw: unknown): AppState {
  const record = isRecord(raw) ? raw : {};
  const rawTheme = asString(record.theme, 'system');
  const theme: ThemeMode =
    rawTheme === 'light' || rawTheme === 'dark' || rawTheme === 'system' ? rawTheme : 'system';
  const rawGroups = record.tabGroups ?? record.tab_groups;
  const tabGroups: TabGroup[] = [];
  if (Array.isArray(rawGroups)) {
    for (const group of rawGroups) {
      if (!isRecord(group) || typeof group.id !== 'string' || group.id.length === 0) continue;
      tabGroups.push({
        id: group.id,
        title: asString(group.title),
        color: isTabGroupColor(group.color) ? group.color : 'blue',
        collapsed: group.collapsed === true
      });
    }
  }
  const rawMap = record.tabGroupMap ?? record.tab_group_map;
  const tabGroupMap = isRecord(rawMap)
    ? Object.fromEntries(
        Object.entries(rawMap).filter((entry): entry is [string, string] => typeof entry[1] === 'string')
      )
    : {};
  return {
    theme,
    recentFiles: asStringArray(record.recentFiles ?? record.recent_files),
    lastTabs: asStringArray(record.lastTabs ?? record.last_tabs),
    tabGroups,
    tabGroupMap
  };
}
