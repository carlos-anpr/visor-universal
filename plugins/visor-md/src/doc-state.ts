const limit = 200;

export function createDocumentState<T extends object>(key: string, validate: (value: Record<string, unknown>) => T) {
  function readEntries() {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    const entries = value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : [];
    return new Map<string, T>(entries.flatMap(([path, state]) =>
      state && typeof state === 'object' && !Array.isArray(state) ? [[path.toLowerCase(), validate(state)]] : []));
  }

  function store(entries: Map<string, T>, path: string, state: T) {
    entries.delete(path);
    entries.set(path, state);
    while (entries.size > limit) entries.delete(entries.keys().next().value!);
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(entries)));
  }

  return {
    restore(filePath: string): T {
      try {
        const path = filePath.toLowerCase();
        const entries = readEntries();
        const saved = entries.get(path);
        if (saved) {
          try { store(entries, path, saved); } catch { /* The saved value can still be read. */ }
          return saved;
        }
      } catch { /* Invalid or unavailable storage must not block opening files. */ }
      return validate({});
    },
    remember(filePath: string, state: T) {
      if (!filePath) return;
      const path = filePath.toLowerCase();
      try {
        let entries: Map<string, T>;
        try { entries = readEntries(); } catch { entries = new Map(); }
        store(entries, path, state);
      } catch { /* Storage restrictions must not affect viewer controls. */ }
    },
  };
}

export function zoomBetween(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}
