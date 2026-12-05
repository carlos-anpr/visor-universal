interface State { zoom: number; activeSheet: number }
const key = 'uvxlsx:docState';
const defaultState: State = { zoom: 100, activeSheet: 0 };
function read(): Map<string, State> {
  const data: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
  return new Map(data && typeof data === 'object' && !Array.isArray(data) ? Object.entries(data) : []);
}
export function remember(path: string, state: State) {
  try {
    let entries: Map<string, State>;
    try { entries = read(); } catch { entries = new Map(); }
    const normalized = path.toLowerCase();
    entries.delete(normalized);
    entries.set(normalized, state);
    while (entries.size > 200) entries.delete(entries.keys().next().value!);
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(entries)));
  } catch { /* El visor funciona si el almacenamiento está deshabilitado. */ }
}
export function restore(path: string): State {
  try {
    const saved = read().get(path.toLowerCase());
    if (!saved) return { ...defaultState };
    const state = {
      zoom: typeof saved.zoom === 'number' && saved.zoom >= 50 && saved.zoom <= 200 ? saved.zoom : 100,
      activeSheet: Number.isInteger(saved.activeSheet) && saved.activeSheet >= 0 ? saved.activeSheet : 0,
    };
    remember(path, state);
    return state;
  } catch { return { ...defaultState }; }
}
