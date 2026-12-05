import type { DataError, DataNode } from './data-types.ts';
import { button, element, field } from './dom.ts';

const chunk = 600;
const traversalLimit = 150_000;
type Item = { node: DataNode; depth: number };
type Entry = { node: DataNode; parent?: Entry };
export function treeView(copy: (value: string | (() => string), notice: string) => void) {
  const pane = element('section', 'tree');
  pane.setAttribute('aria-label', 'Árbol de datos');
  const toolbar = element('div', 'tree-tools');
  const query = field('Filtrar claves o valores');
  const expand = button('Expandir todo', 'plus');
  const collapse = button('Contraer todo', 'minus');
  toolbar.append(query, expand, collapse);
  const viewport = element('div', 'tree-scroll');
  const list = element('div', 'tree-list');
  list.setAttribute('role', 'tree');
  list.setAttribute('aria-label', 'Estructura del documento');
  const empty = element('p', 'tree-empty');
  const more = button('Mostrar más nodos');
  const live = element('output', 'tree-count');
  live.setAttribute('aria-live', 'polite');
  viewport.append(list, empty, more);
  pane.append(toolbar, viewport, live);
  let root: DataNode | undefined, error: DataError | undefined, all = false;
  let max = chunk, timer: ReturnType<typeof setTimeout> | undefined;
  let childCache = new WeakMap<DataNode, DataNode[]>();
  const changed = new Set<string>();
  const children = (node: DataNode) => {
    let list = childCache.get(node);
    if (!list) { list = node.children?.() ?? []; childCache.set(node, list); }
    return list;
  };
  const open = (node: DataNode) => node === root ? !changed.has(node.path) : all !== changed.has(node.path);

  function selectedNodes(needle: string) {
    const accepted = new WeakSet<DataNode>();
    if (!needle || !root) return { accepted, limited: false };
    const pending: Entry[] = [{ node: root }];
    let examined = 0;
    while (pending.length && examined++ < traversalLimit) {
      const current = pending.pop()!;
      const { node } = current;
      if ((node.key + '\n' + node.label).toLocaleLowerCase('es').includes(needle)) {
        let item: Entry | undefined = current;
        while (item && !accepted.has(item.node)) {
          accepted.add(item.node);
          item = item.parent;
        }
      }
      const sub = children(node);
      for (let i = sub.length - 1; i >= 0; i--) pending.push({ node: sub[i], parent: current });
    }
    return { accepted, limited: pending.length > 0 };
  }
  function draw(focusPath?: string) {
    const needle = query.value.trim().toLocaleLowerCase('es');
    const { accepted, limited } = selectedNodes(needle);
    const stack: Item[] = root && (!needle || accepted.has(root)) ? [{ node: root, depth: 0 }] : [];
    const result = document.createDocumentFragment();
    let count = 0;
    let focus: HTMLElement | undefined;
    while (stack.length && count < max) {
      const { node, depth } = stack.pop()!;
      if (needle && !accepted.has(node)) continue;
      const branch = !!node.count, expanded = branch && (needle ? children(node).some(item => accepted.has(item)) : open(node));
      const row = element('div', 'tree-row');
      row.tabIndex = 0;
      row.setAttribute('role', 'treeitem');
      row.setAttribute('aria-level', String(depth + 1));
      row.style.setProperty('--uvcode-depth', String(Math.min(96, depth)));
      row.dataset.path = node.path;
      const toggle = button(expanded ? 'Plegar ' + node.key : 'Desplegar ' + node.key, undefined, expanded ? '⌄' : '›');
      toggle.tabIndex = -1;
      toggle.classList.add('uvcode-disclosure');
      toggle.disabled = !branch || !!needle;
      toggle.classList.toggle('uvcode-leaf', !branch);
      if (branch) row.setAttribute('aria-expanded', String(expanded));
      const label = element('span', 'tree-key', node.key);
      const value = element('span', 'tree-value uvcode-' + node.type, node.label);
      const tools = element('span', 'tree-actions');
      const path = button('Copiar ruta', 'copyPath');
      const data = button('Copiar valor', 'copy');
      path.title = 'Copiar ruta ' + node.path;
      path.addEventListener('click', () => copy(node.path, 'Ruta copiada.'));
      data.addEventListener('click', () => copy(node.copy, 'Valor copiado.'));
      tools.append(path, data);
      function toggleBranch() {
        if (toggle.disabled) return;
        if (changed.has(node.path)) changed.delete(node.path); else changed.add(node.path);
        draw(node.path);
      }
      toggle.addEventListener('click', toggleBranch);
      label.addEventListener('click', toggleBranch);
      row.addEventListener('keydown', event => {
        if (event.target !== row) return;
        if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowRight' && !expanded || event.key === 'ArrowLeft' && expanded) {
          event.preventDefault(); toggleBranch();
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const item = (event.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling) as HTMLElement | null;
          if (!item) return;
          const frame = viewport.getBoundingClientRect(), pos = item.getBoundingClientRect();
          if (pos.top < frame.top) viewport.scrollTop -= frame.top - pos.top;
          else if (pos.bottom > frame.bottom) viewport.scrollTop += pos.bottom - frame.bottom;
          item.focus({ preventScroll: true });
        }
      });
      row.append(toggle, label, value, tools);
      if (node.path === focusPath) focus = row;
      result.append(row);
      count++;
      if (expanded) {
        const collection = children(node);
        for (let i = collection.length - 1; i >= 0; i--) stack.push({ node: collection[i], depth: depth + 1 });
      }
    }
    list.replaceChildren(result);
    empty.hidden = count > 0;
    empty.textContent = error?.text ?? (needle ? 'Sin coincidencias.' : 'Sin datos para mostrar.');
    more.hidden = stack.length === 0;
    live.value = limited ? 'Filtro truncado tras revisar ' + traversalLimit.toLocaleString('es') + ' nodos.'
      : (count ? count.toLocaleString('es') + (stack.length ? '+' : '') + ' nodos visibles' : '');
    if (focus) focus.focus({ preventScroll: true });
  }
  query.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { max = chunk; viewport.scrollTop = 0; draw(); }, 120);
  });
  const switchExpansion = (next: boolean) => {
    all = next; max = chunk; changed.clear();
    if (!next && root) changed.add(root.path);
    viewport.scrollTop = 0;
    draw();
  };
  expand.addEventListener('click', () => switchExpansion(true));
  collapse.addEventListener('click', () => switchExpansion(false));
  more.addEventListener('click', () => { max += chunk; draw(); });
  return {
    pane,
    update(next?: DataNode, issue?: DataError) {
      if (root === next && error === issue) return;
      if (root?.path !== next?.path) { changed.clear(); all = false; viewport.scrollTop = 0; max = chunk; }
      root = next; error = issue; childCache = new WeakMap();
      draw();
    },
    destroy() { clearTimeout(timer); pane.remove(); },
  };
}
