const pageSelector = 'section.uvdocx-doc';

interface TableChunk { first: HTMLTableRowElement; rows: HTMLTableRowElement[] }

function tableChunks(table: HTMLTableElement): TableChunk[] {
  const rows = [...table.rows].filter(row => row.parentElement?.tagName !== 'THEAD');
  const chunks: TableChunk[] = [];
  for (let start = 0; start < rows.length;) {
    let end = start + 1;
    for (let i = start; i < end; i++) {
      for (const cell of rows[i].cells) end = Math.max(end, Math.min(rows.length, i + (cell.rowSpan || 1)));
    }
    chunks.push({ first: rows[start], rows: rows.slice(start, end) });
    start = end;
  }
  return chunks;
}

function removeRepeatedIds(element: HTMLElement) {
  element.removeAttribute('id');
  element.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
}

const px = (value: string) => Number.parseFloat(value) || 0;
const usedHeight = (element: HTMLElement) => {
  const style = getComputedStyle(element);
  return Math.max(0, element.getBoundingClientRect().height + px(style.marginTop) + px(style.marginBottom));
};

/** Move the original nodes so that ranges for headings and search remain valid. */
export function paginateSections(root: HTMLElement) {
  for (const source of [...root.querySelectorAll<HTMLElement>(pageSelector)]) {
    // Only the pages emitted by docx-preview are fed back into the paginator.
    if (source.parentElement?.className !== 'uvdocx-doc-wrapper') continue;
    const minHeight = getComputedStyle(source).minHeight;
    const height = px(minHeight);
    const articles = [...source.querySelectorAll<HTMLElement>(':scope > article')];
    if (!height || !articles.length) continue;
    const footer = source.querySelector<HTMLElement>(':scope > footer');
    const header = source.querySelector<HTMLElement>(':scope > header');
    const notes = [...source.children].filter((node): node is HTMLElement =>
      node instanceof HTMLElement && !articles.includes(node) && node !== header && node !== footer);
    const groups = articles.map(article => ({ template: article.cloneNode(false) as HTMLElement, blocks: [...article.childNodes] }));
    articles.forEach(article => article.remove());
    notes.forEach(note => note.remove());
    const template = source.cloneNode(false) as HTMLElement;
    let page = source;
    let article: HTMLElement;
    let placed = 0;
    let oversized = false;

    function attachArticle(model: HTMLElement) {
      article = model.cloneNode(false) as HTMLElement;
      page.insertBefore(article, page.querySelector(':scope > footer'));
    }
    function finishPage() {
      if (!oversized) page.style.height = minHeight;
      page.dataset.uvdocxPage = oversized ? 'oversized' : 'fixed';
    }
    function nextPage(model: HTMLElement) {
      finishPage();
      const next = template.cloneNode(false) as HTMLElement;
      for (const repeat of [header, footer]) {
        if (!repeat) continue;
        const clone = repeat.cloneNode(true) as HTMLElement;
        removeRepeatedIds(clone);
        next.append(clone);
      }
      page.after(next);
      page = next;
      oversized = false;
      placed = 0;
      attachArticle(model);
    }
    function fits(last: Node) {
      const bounds = page.getBoundingClientRect();
      const style = getComputedStyle(page);
      const bottom = bounds.top + height - px(style.paddingBottom);
      const reserve = page.querySelector<HTMLElement>(':scope > footer');
      const end = last instanceof HTMLElement
        ? Math.max(last.getBoundingClientRect().bottom + Math.max(0, px(getComputedStyle(last).marginBottom)), article.getBoundingClientRect().bottom)
        : article.getBoundingClientRect().bottom;
      return end <= bottom - (reserve ? usedHeight(reserve) : 0) + 1;
    }
    function addBlock(block: Node, model: HTMLElement) {
      article.append(block);
      if (!fits(block) && placed) {
        block.parentNode?.removeChild(block);
        nextPage(model);
        article.append(block);
      }
      if (!fits(block)) oversized = true;
      if (block.nodeType === Node.ELEMENT_NODE || block.textContent?.trim()) placed++;
    }
    function addTable(table: HTMLTableElement, model: HTMLElement) {
      article.append(table);
      if (fits(table)) { placed++; return; }
      const chunks = tableChunks(table);
      if (chunks.length < 2) {
        table.remove();
        addBlock(table, model);
        return;
      }

      const rows = chunks.flatMap(chunk => chunk.rows);
      const shells = new Map<HTMLElement, HTMLElement>();
      for (const row of rows) {
        if (row.parentElement && row.parentElement !== table && !shells.has(row.parentElement)) {
          shells.set(row.parentElement, row.parentElement.cloneNode(false) as HTMLElement);
        }
      }
      const parents = new Map(rows.map(row => [row, row.parentElement!]));
      rows.forEach(row => row.remove());
      table.remove();
      let fragment = table;
      let rowsOnFragment = 0;
      const continuation = () => {
        const clone = table.cloneNode(false) as HTMLTableElement;
        clone.removeAttribute('id');
        for (const child of table.children) {
          if (['COLGROUP', 'THEAD'].includes(child.tagName)) {
            const repeated = child.cloneNode(true) as HTMLElement;
            removeRepeatedIds(repeated);
            clone.append(repeated);
          }
        }
        return clone;
      };
      const containers = new Map<HTMLElement, HTMLElement>();
      function put(chunk: TableChunk) {
        const parent = parents.get(chunk.first)!;
        let target = containers.get(parent);
        if (!target) {
          target = parent === table ? fragment : fragment === table ? parent : shells.get(parent)!.cloneNode(false) as HTMLElement;
          if (target !== fragment && target.parentElement !== fragment) fragment.append(target);
          containers.set(parent, target);
        }
        target.append(...chunk.rows);
      }
      for (const chunk of chunks) {
        if (!fragment.parentElement) article.append(fragment);
        put(chunk);
        if (!fits(fragment) && (placed || rowsOnFragment)) {
          chunk.rows.forEach(row => row.remove());
          if (!rowsOnFragment) fragment.remove();
          nextPage(model);
          if (rowsOnFragment) fragment = continuation();
          rowsOnFragment = 0;
          containers.clear();
          article.append(fragment);
          put(chunk);
        }
        if (!fits(fragment)) oversized = true;
        rowsOnFragment += chunk.rows.length;
      }
      placed++;
    }

    for (const group of groups) {
      attachArticle(group.template);
      for (const block of group.blocks) {
        if (block instanceof HTMLTableElement) addTable(block, group.template);
        else addBlock(block, group.template);
      }
    }
    if (notes.length) {
      // Preserve docx-preview's notes once, at the end of the source section.
      const last = groups.at(-1)!;
      for (const note of notes) addBlock(note, last.template);
    }
    finishPage();
  }
}
