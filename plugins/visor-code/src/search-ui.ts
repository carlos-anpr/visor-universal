import type { EditorView } from '@codemirror/view';
import { button, element, field } from './dom.ts';
import { paintMatches, reveal } from './editor.ts';
import type { SearchResult } from './search-engine.ts';

declare const __UV_CODE_SEARCH_WORKER__: string;

export function searchBar(view: EditorView, showSource: () => void) {
  const pane = element('section', 'search');
  pane.setAttribute('role', 'search');
  pane.setAttribute('aria-label', 'Buscar y reemplazar');
  pane.hidden = true;
  const query = field('Buscar');
  const replacement = field('Reemplazar por');
  const matchCase = button('Distinguir mayúsculas', undefined, 'Aa');
  const regex = button('Expresión regular', undefined, '.*');
  regex.title = 'Expresión regular (ej. minu.*e para cualquier texto, \\d+ para números)';
  const listToggle = button('Mostrar u ocultar lista de resultados con vista previa', undefined, 'Lista');
  const prev = button('Coincidencia anterior', 'up');
  const next = button('Coincidencia siguiente', 'down');
  const closeButton = button('Cerrar búsqueda', 'close');
  const replace = button('Reemplazar');
  const all = button('Reemplazar todo');
  const count = element('output', 'search-count');
  count.setAttribute('aria-live', 'polite');
  const error = element('p', 'search-error');
  error.setAttribute('role', 'status');
  error.hidden = true;
  const results = element('div', 'search-results');
  results.setAttribute('role', 'listbox');
  results.setAttribute('aria-label', 'Coincidencias encontradas');
  results.hidden = true;
  const first = element('div', 'search-line');
  const second = element('div', 'search-line');
  first.append(query, matchCase, regex, listToggle, count, prev, next, closeButton);
  second.append(replacement, replace, all);
  pane.append(first, second, error, results);
  let exact = false, regular = false, replaceMode = false, listOpen = true;
  let active = -1;
  let renderedLimit = 200;
  let lastRenderedMatches: SearchResult['matches'] | null = null;
  let result: SearchResult = { matches: [], truncated: false };
  let worker: Worker | undefined, url: string | undefined, inProgress = false, showBusyText = false;
  let timer: ReturnType<typeof setTimeout> | undefined, deadline: ReturnType<typeof setTimeout> | undefined, busyTimer: ReturnType<typeof setTimeout> | undefined;
  let source = view.state.doc;
  let desired: number | undefined;

  function stopWorker() {
    clearTimeout(deadline);
    clearTimeout(busyTimer);
    showBusyText = false;
    worker?.terminate(); worker = undefined; inProgress = false;
  }
  function stop() {
    clearTimeout(timer);
    stopWorker();
  }
  function showError(text: string) {
    result = { matches: [], truncated: false, error: text };
    active = -1;
    update();
  }
  function buildSnippet(doc: typeof source, from: number, to: number) {
    const line = doc.lineAt(from);
    const text = line.text;
    const relFrom = Math.max(0, from - line.from);
    const relTo = Math.min(text.length, Math.max(relFrom, to - line.from));
    const ctxBefore = 42;
    const ctxAfter = 76;
    const start = Math.max(0, relFrom - ctxBefore);
    const end = Math.min(text.length, relTo + ctxAfter);
    const before = (start > 0 ? '…' : '') + text.slice(start, relFrom);
    const hit = text.slice(relFrom, relTo) || (to > from ? doc.sliceString(from, Math.min(to, from + 40)) : '');
    const after = text.slice(relTo, end) + (end < text.length ? '…' : '');
    return { lineNumber: line.number, before, hit, after };
  }

  function renderResults(forceRebuild = false) {
    const hasMatches = result.matches.length > 0 && source === view.state.doc;
    const shouldShow = listOpen && hasMatches && Boolean(query.value);
    results.hidden = !shouldShow;
    results.classList.toggle('uvcode-search-results-busy', inProgress);
    if (!shouldShow) {
      if (!hasMatches || !query.value) {
        results.textContent = '';
        lastRenderedMatches = null;
      }
      return;
    }

    if (forceRebuild || lastRenderedMatches !== result.matches) {
      lastRenderedMatches = result.matches;
      const frag = document.createDocumentFragment();
      const total = result.matches.length;
      const limit = Math.min(total, renderedLimit);
      for (let i = 0; i < limit; i += 1) {
        const m = result.matches[i];
        const { lineNumber, before, hit, after } = buildSnippet(source, m.from, m.to);
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'uvcode-search-hit';
        row.setAttribute('role', 'option');
        row.dataset.index = String(i);
        const ln = element('span', 'search-hit-line', 'L. ' + lineNumber);
        const preview = element('span', 'search-hit-text');
        if (before) preview.append(document.createTextNode(before));
        const mark = document.createElement('mark');
        mark.className = 'uvcode-search-hit-mark';
        mark.textContent = hit;
        preview.append(mark);
        if (after) preview.append(document.createTextNode(after));
        row.append(ln, preview);
        frag.append(row);
      }
      if (total > limit) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'uvcode-search-more';
        more.textContent = `Mostrar más (${limit.toLocaleString('es')} de ${total.toLocaleString('es')})`;
        more.addEventListener('click', () => {
          renderedLimit += 200;
          renderResults(true);
        });
        frag.append(more);
      }
      results.textContent = '';
      results.append(frag);
    }

    if (active >= renderedLimit) {
      renderedLimit = Math.ceil((active + 1) / 200) * 200;
      renderResults(true);
      return;
    }

    results.querySelectorAll<HTMLButtonElement>('.uvcode-search-hit').forEach(row => {
      const isCurrent = Number(row.dataset.index) === active;
      row.classList.toggle('uvcode-search-hit-active', isCurrent);
      row.setAttribute('aria-selected', String(isCurrent));
      if (isCurrent) {
        row.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  function update() {
    const label = result.matches.length
      ? (active + 1) + ' de ' + result.matches.length.toLocaleString('es') + (result.truncated ? '+' : '')
      : (query.value ? '0 de 0' : '');
    count.value = showBusyText ? 'Buscando…' : label;
    error.hidden = !result.error && !result.truncated;
    error.textContent = result.error ?? (result.truncated ? 'Acota la búsqueda para reemplazar todas las coincidencias.' : '');
    prev.disabled = next.disabled = replace.disabled = inProgress || !result.matches.length;
    all.disabled = replace.disabled || result.truncated;
    paintMatches(view, result.matches, active);
    renderResults();
  }
  function run(jump: boolean) {
    if (pane.hidden) return;
    if (inProgress) stopWorker();
    if (!query.value) { showError(''); return; }
    source = view.state.doc;
    renderedLimit = 200;
    try {
      url ??= URL.createObjectURL(new Blob([__UV_CODE_SEARCH_WORKER__], { type: 'text/javascript' }));
      worker ??= new Worker(url);
      const current = worker;
      inProgress = true;
      showBusyText = false;
      busyTimer = setTimeout(() => {
        if (inProgress && worker === current) {
          showBusyText = true;
          update();
        }
      }, 180);
      results.classList.add('uvcode-search-results-busy');
      current.onmessage = event => {
        if (worker !== current) return;
        clearTimeout(deadline); clearTimeout(busyTimer); inProgress = false; showBusyText = false;
        result = event.data as SearchResult;
        const pos = desired ?? view.state.selection.main.from;
        desired = undefined;
        active = result.matches.findIndex(item => item.from >= pos);
        if (active < 0 && result.matches.length) active = 0;
        if (jump && active >= 0) selectMatch(active);
        else update();
      };
      current.onerror = () => { stopWorker(); showError('No se pudo iniciar el buscador.'); };
      deadline = setTimeout(() => {
        stopWorker();
        showError('La expresión tardó demasiado. Simplifica el patrón o acota la búsqueda.');
      }, 1100);
      current.postMessage({ document: source.toString(), query: query.value, caseSensitive: exact, regex: regular, replace: replacement.value });
    } catch { stopWorker(); showError('No se pudo iniciar el buscador.'); }
  }
  function schedule(jump: boolean) {
    clearTimeout(timer);
    if (inProgress) stopWorker();
    if (!query.value) {
      result = { matches: [], truncated: false };
      active = -1;
      update();
      return;
    }
    timer = setTimeout(() => run(jump), 95);
  }
  function selectMatch(index: number) {
    if (!result.matches.length || source !== view.state.doc) return;
    active = (index + result.matches.length) % result.matches.length;
    const { from, to } = result.matches[active];
    reveal(view, from, to);
    update();
  }
  function substitute(every: boolean) {
    if (!result.matches.length || source !== view.state.doc || (every && result.truncated)) return;
    const selected = every ? result.matches : [result.matches[active]];
    const first = selected[0];
    if (!first) return;
    desired = every ? view.state.selection.main.from : first.from + (first.substitute?.length ?? 0);
    view.dispatch({ changes: selected.map(item => ({ from: item.from, to: item.to, insert: item.substitute ?? '' })),
      userEvent: 'input.replace' });
    clearTimeout(timer);
    run(!every);
  }
  function hide(focus = true) {
    pane.hidden = true;
    stop();
    paintMatches(view, [], -1);
    if (focus) view.focus();
  }
  const pressed = () => {
    matchCase.setAttribute('aria-pressed', String(exact));
    regex.setAttribute('aria-pressed', String(regular));
    listToggle.setAttribute('aria-pressed', String(listOpen));
  };
  pressed();
  matchCase.addEventListener('click', () => { exact = !exact; pressed(); schedule(true); query.focus(); });
  regex.addEventListener('click', () => { regular = !regular; pressed(); schedule(true); query.focus(); });
  listToggle.addEventListener('click', () => { listOpen = !listOpen; pressed(); renderResults(); query.focus(); });
  results.addEventListener('click', event => {
    const hit = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('.uvcode-search-hit');
    if (!hit) return;
    const idx = Number(hit.dataset.index);
    if (Number.isInteger(idx) && idx >= 0) {
      selectMatch(idx);
    }
  });
  query.addEventListener('input', () => schedule(true));
  replacement.addEventListener('input', () => schedule(false));
  prev.addEventListener('click', () => selectMatch(active - 1));
  next.addEventListener('click', () => selectMatch(active + 1));
  replace.addEventListener('click', () => substitute(false));
  all.addEventListener('click', () => substitute(true));
  closeButton.addEventListener('click', () => hide());
  pane.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); hide(); }
    else if (event.key === 'Enter' && event.target === query) {
      event.preventDefault(); event.stopPropagation(); selectMatch(active + (event.shiftKey ? -1 : 1));
    } else if (event.key === 'Enter' && event.target === replacement) {
      event.preventDefault(); event.stopPropagation(); substitute(false);
    }
  });
  return {
    pane,
    show(replacing = false) {
      showSource();
      const wasHidden = pane.hidden;
      pane.hidden = false;
      replaceMode = replacing || (!wasHidden && replaceMode);
      second.hidden = !replaceMode;
      if (wasHidden) {
        const { from, to } = view.state.selection.main;
        const selected = view.state.sliceDoc(from, to);
        if (selected && !selected.includes('\n') && selected.length < 512) query.value = selected;
      }
      run(false);
      (replacing && query.value ? replacement : query).focus();
      (replacing && query.value ? replacement : query).select();
    },
    changed() { if (!pane.hidden && source !== view.state.doc) schedule(true); },
    hide,
    destroy() { stop(); if (url) URL.revokeObjectURL(url); pane.remove(); },
  };
}
