import JSZip from 'jszip';
import { child, parseXml, printXml, val, WORD, WordStyles } from './ooxml-editor';

const NUMBER = /^\d*\.?\d+$/;

/** docx-preview escribe el interlineado como múltiplo del tamaño; Word lo aplica a la altura natural de la fuente. */
function rule(value: string): [string, string] | undefined {
  if (NUMBER.test(value)) return [value, '0px'];
  const least = /^calc\(100% \+ (.+)\)$/.exec(value)?.[1];
  if (least) return ['1', least];
  if (/^[\d.]+(?:pt|px)$/.test(value)) return ['0', value];
}

export function translateSpacing(css: string) {
  return css.replace(/line-height:\s*([^;}]+)/g, (all, value: string) => {
    const found = rule(value.trim());
    return found ? '--uv-line:' + found[0] + ';--uv-least:' + found[1] : all;
  });
}

export function setLineSpacing(p: HTMLElement, multiple: number, least = 0) {
  p.style.lineHeight = '';
  p.style.setProperty('--uv-line', String(multiple));
  p.style.setProperty('--uv-least', least + 'px');
}

export const lineRules = `
.uvdocx-doc p, .uvdocx-doc p span { line-height: max(calc(var(--uv-line,1) * var(--uv-natural,1.2) * 1em), var(--uv-least,0px)) }
.uvdocx-doc p:not(.uvdocx-inked) { min-height: max(calc(var(--uv-line,1) * var(--uv-natural,1.2) * 1em), var(--uv-least,0px)) }
.uvdocx-doc p.uvdocx-inked { line-height: 0; min-height: 0 }
.uvdocx-doc p::before { font-size: var(--uv-mark,inherit) }
`;

/** Altura de línea «sencilla» de cada fuente, medida en el propio navegador. */
export function applyNaturalHeights(page: HTMLElement) {
  const inline = page.querySelectorAll<HTMLElement>('[style*="line-height"]');
  for (const node of inline) {
    const found = rule(node.style.lineHeight);
    if (!found) continue;
    node.style.lineHeight = '';
    node.style.setProperty('--uv-line', found[0]);
    node.style.setProperty('--uv-least', found[1]);
  }
  // La marca de párrafo sólo da altura a los párrafos vacíos; en el resto mandan sus letras.
  for (const p of page.querySelectorAll('p')) {
    if ([...p.querySelectorAll('span')].some(span => span.firstChild?.nodeType === Node.TEXT_NODE && span.textContent?.trim())) p.classList.add('uvdocx-inked');
    // Un salto al final del párrafo deja una línea vacía en Word; el navegador la omitiría.
    const breaks = [...p.querySelectorAll('br')], last = breaks.at(-1);
    if (last) {
      const tail = document.createRange();
      tail.setStartAfter(last); tail.setEnd(p, p.childNodes.length);
      if (!tail.toString() && !tail.cloneContents().querySelector('img,svg,br')) last.after('\u200b');
    }
  }
  const groups = new Map<string, HTMLElement[]>();
  for (const node of page.querySelectorAll<HTMLElement>('p, p span')) {
    const family = getComputedStyle(node).fontFamily;
    const group = groups.get(family);
    if (group) group.push(node); else groups.set(family, [node]);
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;font-size:200px;line-height:normal;white-space:pre';
  probe.textContent = 'Hg';
  page.append(probe);
  const ratios = [...groups.keys()].map(family => { probe.style.fontFamily = family; return probe.getBoundingClientRect().height / 200; });
  probe.remove();
  [...groups.values()].forEach((nodes, i) => {
    for (const node of nodes) node.style.setProperty('--uv-natural', ratios[i].toFixed(4));
  });
}

/** docx-preview ignora `w:cr`, que Word trata como un salto de línea. */
export function normalizeBreaks(doc: Document) {
  for (const node of Array.from(doc.getElementsByTagNameNS(WORD, 'cr'))) node.replaceWith(doc.createElementNS(WORD, 'w:br'));
  return doc;
}

/** Word suma el espacio posterior y el anterior; CSS se quedaría con el mayor. */
export function applyParagraphGaps(nodes: Map<number, HTMLElement>, source: Element[], styles: WordStyles) {
  const owners = new Map([...nodes].map(([index, node]) => [node, source[index]]));
  const px = (value: string) => Number.parseFloat(value) || 0;
  const changes: (() => void)[] = [];
  const inList = (xml?: Element) => !!child(child(xml, 'pPr'), 'numPr');
  const auto = (xml: Element | undefined, side: string) => !!xml && /^(?:1|true|on)$/.test(styles.spacing(xml, side + 'Autospacing') ?? '');
  for (const [p, xml] of owners) {
    if (styles.flag(xml, 'keepNext')) p.dataset.uvKeep = '1';
    if (styles.flag(xml, 'keepLines')) p.dataset.uvWhole = '1';
    // Espaciado «automático» de HTML: 14 pt que se funden con los del vecino y desaparecen en los bordes de la celda.
    const alone = (sibling: Element | null) => !sibling && !!p.closest('td,th');
    const listed = (sibling: Element | null) => inList(xml) && inList(owners.get(sibling as HTMLElement));
    const gap = (sibling: Element | null) => alone(sibling) || listed(sibling) ? '0' : '14pt';
    if (auto(xml, 'before')) p.style.marginTop = gap(p.previousElementSibling);
    if (auto(xml, 'after')) p.style.marginBottom = gap(p.nextElementSibling);
    const size = Number(val(child(child(child(xml, 'pPr'), 'rPr'), 'sz'))) / 2;
    if (size && !p.classList.contains('uvdocx-inked')) p.style.fontSize = size + 'pt';
    else if (size) {
      // El número o la viñeta toman el tamaño de la marca de párrafo, no el del texto.
      p.style.setProperty('--uv-mark', size + 'pt');
      const label = p.querySelector<HTMLElement>(':scope > .uvdocx-bullet-label');
      if (label) label.style.fontSize = size + 'pt';
    }
  }
  for (const [p, xml] of owners) {
    const next = p.nextElementSibling;
    if (!(next instanceof HTMLElement) || next.tagName !== 'P') continue;
    const after = px(getComputedStyle(p).marginBottom), before = px(getComputedStyle(next).marginTop);
    const other = owners.get(next);
    const same = other && styles.styleId(xml) === styles.styleId(other);
    const tight = same && styles.flag(xml, 'contextualSpacing'), nextTight = same && styles.flag(other, 'contextualSpacing');
    if (tight || nextTight) changes.push(() => {
      if (tight) p.style.marginBottom = '0';
      if (nextTight) next.style.marginTop = '0';
    });
    else if (after > 0 && before > 0 && !(auto(xml, 'after') && auto(other, 'before'))) changes.push(() => { p.style.marginBottom = after + before + 'px'; });
  }
  changes.forEach(change => change());
}

/** Un documento guardado por Word ya trae sus saltos: lo que él metió en una página cabe en ella. */
export const trustsBreaks = (doc: Document) => doc.getElementsByTagNameNS('*', 'lastRenderedPageBreak').length > 0;

/** `tblGrid` guarda el reparto de columnas que calculó Word por última vez; con ancho «automático» es la única referencia. */
export function applyTableGrids(nodes: Map<number, HTMLElement>, source: Element[]) {
  const seen = new Set<HTMLElement>();
  for (const [index, p] of nodes) {
    const table = p.closest('table');
    let xml: Element | null = source[index].parentElement;
    while (xml && xml.localName !== 'tbl') xml = xml.parentElement;
    if (!table || !xml || seen.has(table)) continue;
    seen.add(table);
    const width = child(child(xml, 'tblPr'), 'tblW');
    if (Number(val(width, 'w')) > 0 && val(width, 'type') !== 'auto') continue;
    const columns = Array.from(child(xml, 'tblGrid')?.children ?? []).map(col => Number(val(col, 'w')) / 15);
    if (!columns.length || columns.some(value => !(value > 0))) continue;
    table.style.width = columns.reduce((sum, value) => sum + value, 0) + 'px';
    table.style.tableLayout = 'fixed';
    table.querySelector(':scope > colgroup')?.remove();
    const group = document.createElement('colgroup');
    for (const value of columns) { const col = document.createElement('col'); col.style.width = value + 'px'; group.append(col); }
    table.prepend(group);
  }
}

const PAGE = '\uE0F1', PAGES = '\uE0F2';
/** Sustituye los campos PAGE y NUMPAGES de cabeceras y pies por marcas que se rellenan tras paginar. */
export async function markPageFields(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  let changed = false;
  for (const name of Object.keys(zip.files).filter(name => /^word\/(?:header|footer)\d*\.xml$/.test(name))) {
    const doc = parseXml(await zip.file(name)!.async('string'));
    const write = (anchor: Element, code: string, model?: Element) => {
      const run = doc.createElementNS(WORD, 'w:r'), text = doc.createElementNS(WORD, 'w:t');
      const props = child(model, 'rPr');
      if (props) run.append(props.cloneNode(true));
      text.textContent = /NUMPAGES/i.test(code) ? PAGES : PAGE;
      run.append(text); anchor.before(run); changed = true;
    };
    for (const field of Array.from(doc.getElementsByTagNameNS(WORD, 'fldSimple'))) {
      const code = val(field, 'instr') ?? '';
      if (/^\s*(?:PAGE|NUMPAGES)\b/i.test(code)) { write(field, code, child(field, 'r')); field.remove(); }
    }
    for (const paragraph of Array.from(doc.getElementsByTagNameNS(WORD, 'p'))) {
      let runs: Element[] | undefined, code = '';
      for (const run of Array.from(paragraph.getElementsByTagNameNS(WORD, 'r'))) {
        const mark = val(child(run, 'fldChar'), 'fldCharType');
        if (mark === 'begin') { runs = []; code = ''; }
        if (!runs) continue;
        runs.push(run);
        code += child(run, 'instrText')?.textContent ?? '';
        if (mark !== 'end') continue;
        if (/^\s*(?:PAGE|NUMPAGES)\b/i.test(code)) {
          write(runs[0], code, runs.find(item => child(item, 't')) ?? runs.find(item => child(item, 'instrText')));
          runs.forEach(item => item.remove());
        }
        runs = undefined;
      }
    }
    if (changed) zip.file(name, printXml(doc));
  }
  return changed ? zip.generateAsync({ type: 'uint8array' }) : bytes;
}
export function fillPageFields(page: HTMLElement) {
  const sheets = [...page.querySelectorAll<HTMLElement>('section.uvdocx-doc')];
  sheets.forEach((sheet, index) => {
    for (const area of sheet.querySelectorAll(':scope > header, :scope > footer')) {
      const walker = document.createTreeWalker(area, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (/[\uE0F1\uE0F2]/.test(node.textContent ?? '')) node.textContent = node.textContent!.replaceAll(PAGE, String(index + 1)).replaceAll(PAGES, String(sheets.length));
      }
    }
  });
}
