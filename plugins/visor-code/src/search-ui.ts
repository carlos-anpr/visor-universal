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
  const first = element('div', 'search-line');
  const second = element('div', 'search-line');
  first.append(query, matchCase, regex, count, prev, next, closeButton);
  second.append(replacement, replace, all);
  pane.append(first, second, error);
  let exact = false, regular = false, replaceMode = false;
  let active = -1;
  let result: SearchResult = { matches: [], truncated: false };
  let worker: Worker | undefined, url: string | undefined, inProgress = false;
  let timer: ReturnType<typeof setTimeout> | undefined, deadline: ReturnType<typeof setTimeout> | undefined;
  let source = view.state.doc;
  let desired: number | undefined;

  function stopWorker() {
    clearTimeout(deadline);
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
  function update() {
    count.value = (active + 1) + ' de ' + result.matches.length.toLocaleString('es') + (result.truncated ? '+' : '');
    count.value = inProgress ? 'Buscando…' : count.value;
    error.hidden = !result.error && !result.truncated;
    error.textContent = result.error ?? (result.truncated ? 'Acota la búsqueda para reemplazar todas las coincidencias.' : '');
    prev.disabled = next.disabled = replace.disabled = inProgress || !result.matches.length;
    all.disabled = replace.disabled || result.truncated;
    paintMatches(view, result.matches, active);
  }
  function run(jump: boolean) {
    if (pane.hidden) return;
    if (inProgress) stopWorker();
    if (!query.value) { showError(''); return; }
    source = view.state.doc;
    result = { matches: [], truncated: false }; active = -1;
    try {
      url ??= URL.createObjectURL(new Blob([__UV_CODE_SEARCH_WORKER__], { type: 'text/javascript' }));
      worker ??= new Worker(url);
      const current = worker;
      inProgress = true;
      update();
      current.onmessage = event => {
        if (worker !== current) return;
        clearTimeout(deadline); inProgress = false;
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
    result = { matches: [], truncated: false }; active = -1;
    update();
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
  };
  pressed();
  matchCase.addEventListener('click', () => { exact = !exact; pressed(); schedule(true); query.focus(); });
  regex.addEventListener('click', () => { regular = !regular; pressed(); schedule(true); query.focus(); });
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
