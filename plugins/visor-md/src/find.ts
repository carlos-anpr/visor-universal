import type { EditorView } from '@codemirror/view';
import { SearchQuery } from '@codemirror/search';
import { button, element } from './dom';
import { paintMatches, type Match } from './editor';

export function createFind(view: () => EditorView, reveal: (match: Match) => void) {
  const panel = element('section', 'find');
  panel.setAttribute('role', 'search');
  panel.setAttribute('aria-label', 'Buscar y reemplazar');
  panel.hidden = true;
  const query = element('input', 'field');
  query.type = 'search';
  query.placeholder = 'Buscar en el documento…';
  query.setAttribute('aria-label', query.placeholder);
  const replacement = element('input', 'field');
  replacement.placeholder = 'Reemplazar por…';
  replacement.setAttribute('aria-label', replacement.placeholder);
  const counter = element('output', 'counter');
  counter.setAttribute('aria-live', 'polite');
  const caseButton = button('Aa', 'Coincidir mayúsculas', () => {
    matchCase = !matchCase;
    caseButton.setAttribute('aria-pressed', String(matchCase));
    refresh(true);
  });
  caseButton.setAttribute('aria-pressed', 'false');
  const previous = button('', 'Coincidencia anterior (Mayús+Enter)', () => step(-1), 'prev');
  const next = button('', 'Coincidencia siguiente (Enter)', () => step(1), 'next');
  const replace = button('Reemplazar', 'Reemplazar coincidencia', () => apply(false));
  const replaceAll = button('Reemplazar todo', 'Reemplazar todas las coincidencias', () => apply(true));
  const replaceRow = element('div', 'find-row');
  const searchRow = element('div', 'find-row');
  searchRow.append(query, counter, caseButton, previous, next, button('', 'Cerrar búsqueda (Esc)', close, 'close'));
  replaceRow.append(replacement, replace, replaceAll);
  panel.append(searchRow, replaceRow);
  let matches: Match[] = [];
  let active = -1;
  let matchCase = false;
  let frame = 0;
  let afterReplace: number | undefined;
  let previousFocus: HTMLElement | null = null;

  function redraw(jump: boolean) {
    paintMatches(view(), matches, active);
    counter.textContent = matches.length ? (active + 1) + ' de ' + matches.length : query.value ? 'Sin resultados' : '';
    previous.disabled = next.disabled = replace.disabled = replaceAll.disabled = !matches.length;
    if (jump && matches[active]) reveal(matches[active]);
  }

  function refresh(jump = false) {
    if (panel.hidden) return;
    cancelAnimationFrame(frame);
    frame = 0;
    const instance = view();
    const previousPosition = afterReplace ?? (jump ? instance.state.selection.main.from : matches[active]?.from) ??
      instance.state.selection.main.from;
    afterReplace = undefined;
    const search = new SearchQuery({ search: query.value, caseSensitive: matchCase, literal: true });
    matches = [];
    if (search.valid) {
      const cursor = search.getCursor(instance.state);
      for (let match = cursor.next(); !match.done; match = cursor.next()) matches.push(match.value);
    }
    active = matches.findIndex(match => match.from >= previousPosition);
    if (active < 0 && matches.length) active = 0;
    redraw(jump);
  }

  function step(direction: number) {
    if (frame) refresh();
    if (!matches.length) return;
    active = (active + direction + matches.length) % matches.length;
    redraw(true);
  }

  function apply(all: boolean) {
    if (frame) refresh();
    if (!matches[active]) return;
    const target = matches[active];
    afterReplace = target.from + replacement.value.length;
    const changes = (all ? matches : [target]).map(range => ({ ...range, insert: replacement.value }));
    view().dispatch({ changes, userEvent: 'input.replace' });
    refresh(!all);
  }

  function close() {
    cancelAnimationFrame(frame);
    frame = 0;
    panel.hidden = true;
    paintMatches(view(), [], -1);
    if (previousFocus?.isConnected && !previousFocus.closest('[hidden]')) previousFocus.focus({ preventScroll: true });
    previousFocus = null;
  }

  query.addEventListener('input', () => refresh(true));
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    if (event.target === replacement) apply(event.ctrlKey);
    else step(event.shiftKey ? -1 : 1);
  });

  return { panel, open(replaceMode: boolean) {
    if (panel.hidden && document.activeElement instanceof HTMLElement) previousFocus = document.activeElement;
    panel.hidden = false;
    replaceRow.hidden = !replaceMode;
    if (replaceMode && query.value) replacement.focus();
    else { query.focus(); query.select(); }
    refresh();
  }, changed() {
    if (!panel.hidden && !frame) frame = requestAnimationFrame(() => refresh());
  }, destroy() { cancelAnimationFrame(frame); } };
}
