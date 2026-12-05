export type Mode = 'code' | 'split' | 'tree' | 'preview';
export interface DocState { zoom: number; viewMode: Mode; wrap: boolean }
const key = 'uvcode:docState';
function entries() {
  const value: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
  return new Map<string, Partial<DocState>>(value && typeof value === 'object' && !Array.isArray(value)
    ? Object.entries(value).filter(([, entry]) => entry && typeof entry === 'object') : []);
}
export function remember(path: string, state: DocState) {
  try {
    let list: ReturnType<typeof entries>;
    try { list = entries(); } catch { list = new Map(); }
    const normalized = path.toLowerCase();
    list.delete(normalized);
    list.set(normalized, state);
    while (list.size > 200) list.delete(list.keys().next().value!);
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(list)));
  } catch { /* El visor también funciona sin almacenamiento local. */ }
}
export function restore(path: string, modes: readonly Mode[], defaultMode: Mode): DocState {
  let saved: Partial<DocState> | undefined;
  try { saved = entries().get(path.toLowerCase()); } catch { /* Preferencias inválidas o no disponibles. */ }
  const zoom = typeof saved?.zoom === 'number' && saved.zoom >= 50 && saved.zoom <= 200 ? saved.zoom : 100;
  const state = { zoom, viewMode: saved?.viewMode && modes.includes(saved.viewMode) ? saved.viewMode : defaultMode, wrap: saved?.wrap ?? false };
  remember(path, state);
  return state;
}
