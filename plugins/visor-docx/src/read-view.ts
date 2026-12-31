import { renderAsync } from 'docx-preview';
import { child, paragraphs, parseXml, readDocx, wordElements, saveDocxEdits, val, withBookmarks, WordStyles } from './ooxml-editor';
import { element, escapeHtml } from './dom';
import { paginateSections } from './pagination';
import { bulletGlyph } from './legacy-model';
import { applyNaturalHeights, applyParagraphGaps, applyTableGrids, fillPageFields, lineRules, markPageFields, normalizeBreaks, setLineSpacing, translateSpacing, trustsBreaks } from './word-layout';
import { layoutWord, type WordLayout } from './word-engine';
import JSZip from 'jszip';

const options = {
  className: 'uvdocx-doc', renderAltChunks: false, useBase64URL: true, experimental: false,
  ignoreLastRenderedPageBreak: false,
};

const appearance = `
.uvdocx-doc-wrapper { background: transparent !important; padding: 18px !important; align-items: flex-start !important; width: max-content; min-width: 100%; box-sizing: border-box; font: 11pt/normal Calibri, Carlito, Arial, "Liberation Sans", "DejaVu Sans", sans-serif }
.uvdocx-doc-wrapper > section.uvdocx-doc { margin-inline: auto; margin-bottom: 22px !important; box-shadow: var(--uvdocx-paper-shadow, 0 8px 28px #0f172a24) !important; border-radius: 3px; flex: none }
.uvdocx-doc-wrapper > section.uvdocx-doc:last-child { margin-bottom: 0 !important }
.uvdocx-doc a[href] { text-decoration: underline; cursor: pointer }
.uvdocx-doc > :is(article,header,footer) { flex-shrink: 0 }
.uvdocx-doc p img { vertical-align: -0.15em }
.uvdocx-inline-gap { margin-inline-end: 0.3em }
.uvdocx-layout-tab { display: inline-block; white-space: pre; overflow: hidden; vertical-align: bottom }
.uvdocx-doc p.uvdocx-bullet { display: block }
.uvdocx-doc p.uvdocx-bullet::before { content: none !important }
.uvdocx-bullet-label { display: inline-block; width: var(--uvdocx-bullet-gap); white-space: pre; user-select: none }
`;

async function render(bytes: Uint8Array) {
  const page = element('div', 'reading');
  const styles = element('div', 'reading-styles');
  await renderAsync(Uint8Array.from(bytes).buffer, page, styles, options);
  for (const sheet of styles.querySelectorAll('style')) sheet.textContent = translateSpacing(sheet.textContent ?? '');
  for (const link of page.querySelectorAll('a[href]')) {
    if (!/^(?:#|https?:|mailto:)/i.test(link.getAttribute('href') ?? '')) link.removeAttribute('href');
    link.removeAttribute('target');
  }
  for (const image of page.querySelectorAll('img[src]')) {
    if (!image.getAttribute('src')?.startsWith('data:')) image.removeAttribute('src');
  }
  return { page, styles };
}

function normalizeTableHeaders(doc: Document, nodes: Map<number, HTMLElement>) {
  const starts = new Map<HTMLTableElement, Set<HTMLTableRowElement>>();
  for (const [index, paragraph] of paragraphs(doc).entries()) {
    const rowXml = paragraph.closest('tr') ?? (() => {
      for (let node = paragraph.parentElement; node; node = node.parentElement) if (node.localName === 'tr') return node;
    })();
    const repeat = child(rowXml ?? undefined, 'trPr');
    const header = child(repeat, 'tblHeader');
    if (!header || ['0','false','off'].includes(val(header) ?? '1')) continue;
    const row = nodes.get(index)?.closest<HTMLTableRowElement>('tr');
    const table = row?.closest<HTMLTableElement>('table');
    if (!row || !table) continue;
    if (!starts.has(table)) starts.set(table, new Set());
    starts.get(table)!.add(row);
  }
  for (const [table, heads] of starts) {
    const rows = [...table.rows];
    if (!heads.has(rows[0])) continue;
    const thead = table.createTHead();
    for (const row of rows) {
      if (!heads.has(row)) break;
      thead.append(row);
    }
  }
}

function finishTabs(p: HTMLElement, xml?: Element) {
  const props = child(xml, 'pPr');
  const stops = Array.from(child(props, 'tabs')?.children ?? [])
    .map(node => ({ at: Number(val(node,'pos')) / 15, type: val(node) }))
    .filter(tab => Number.isFinite(tab.at)).sort((a,b) => a.at-b.at);
  const tabs = [...p.querySelectorAll('span')].filter(span => span.childNodes.length === 1 &&
    span.firstChild?.nodeType === Node.TEXT_NODE && span.textContent === '\u2003');
  for (const tab of tabs) {
    const start = tab.getBoundingClientRect().left;
    const offset = start - p.getBoundingClientRect().left;
    const next = stops.find(stop => stop.at > offset + .5 && stop.type !== 'clear');
    let width = next ? next.at - offset : Math.max(4, (Math.floor(offset/48)+1)*48-offset);
    if (next?.type === 'right' || next?.type === 'center') {
      const field = document.createRange();
      field.setStartAfter(tab);
      const following = tabs[tabs.indexOf(tab)+1];
      if (following) field.setEndBefore(following);
      else field.setEnd(p,p.childNodes.length);
      const textWidth = field.getBoundingClientRect().width;
      width -= textWidth * (next.type === 'right' ? 1 : .5);
    }
    tab.classList.add('uvdocx-layout-tab');
    tab.setAttribute('aria-hidden','true');
    tab.style.width = Math.max(4,width)+'px';
  }
}

function applySpacing(p: HTMLElement, xml: Element, binary: boolean) {
  const prop=child(child(xml,'pPr'),'spacing');
  if(!prop) return;
  for(const [key,side] of [['before','marginTop'],['after','marginBottom']] as const){
    const value=Number(val(prop,key));
    if(Number.isFinite(value))p.style[side]=value/15+'px';
  }
  if(binary){
    const sizes=[...p.querySelectorAll('span')].filter(span=>span.firstChild?.nodeType===Node.TEXT_NODE&&span.textContent?.trim()&&span.style.fontSize)
      .map(span=>Number.parseFloat(getComputedStyle(span).fontSize));
    if(sizes.length)p.style.fontSize=Math.max(...sizes)+'px';
  }
  const line=Number(val(prop,'line')), rule=val(prop,'lineRule');
  if(line>0){
    if(rule==='exact')setLineSpacing(p,0,line/15);
    else if(rule==='atLeast')setLineSpacing(p,1,line/15);
    else setLineSpacing(p,line/240);
  } else if(binary) setLineSpacing(p,1);
}

function renderBullets(xml: Document | undefined, nodes: Map<number,HTMLElement>, source: Element[]) {
  if(!xml)return;
  const abstract=new Map(wordElements(xml,'abstractNum').map(num=>[val(num,'abstractNumId'),num]));
  const lists=new Map(wordElements(xml,'num').map(num=>[val(num,'numId'),abstract.get(val(child(num,'abstractNumId')))]));
  for(const [index,p] of nodes){
    const props=child(source[index],'pPr');
    const num=child(props,'numPr');
    if(!num)continue;
    const id=val(child(num,'numId'));
    const level=val(child(num,'ilvl'))??'0';
    const list=lists.get(id);
    const definition=list && wordElements(list,'lvl').find(lvl=>val(lvl,'ilvl')===level);
    if(val(child(definition,'numFmt'))!=='bullet')continue;
    const ind=child(child(definition,'pPr'),'ind');
    const direct=child(props,'ind');
    const left=Number(val(direct,'left')??val(ind,'left')??360)/15;
    const hanging=Number(val(direct,'hanging')??val(ind,'hanging')??240)/15;
    const gap=Math.max(9,hanging);
    p.classList.add('uvdocx-bullet');
    p.style.marginLeft=left+'px';
    p.style.textIndent=-gap+'px';
    p.style.setProperty('--uvdocx-bullet-gap',gap+'px');
    const mark=element('span','bullet-label');
    mark.textContent=bulletGlyph(val(child(definition,'lvlText'))??'');
    mark.setAttribute('aria-hidden','true');
    mark.contentEditable='false';
    mark.style.textIndent='0';
    p.prepend(mark);
  }
}

function polishInline(page: HTMLElement, doc: Document, nodes: Map<number, HTMLElement>, numbering: Document | undefined) {
  const source = paragraphs(doc);
  const binary = doc.documentElement.getAttributeNS('urn:visor-universal:word','imported') === 'binary';
  for(const [index,p] of nodes) applySpacing(p,source[index],binary);
  renderBullets(numbering,nodes,source);
  for (const p of page.querySelectorAll('p')) {
    if (p.querySelector('img')) {
      const parts = [...p.querySelectorAll('img,span')].filter(node => node.tagName==='IMG' ||
        node.childNodes.length===1 && node.firstChild?.nodeType===Node.TEXT_NODE);
      for (let i=0;i<parts.length;i++) {
        const node=parts[i];
        if (node.tagName!=='IMG') continue;
        const next=parts.slice(i+1).find(part=>part.tagName==='IMG'||part.textContent?.length);
        if(next && (next.tagName==='IMG' || !/^\s/.test(next.textContent??''))) node.classList.add('uvdocx-inline-gap');
      }
    }
  }
  const sources=new Map([...nodes].map(([index,node])=>[node,source[index]]));
  page.querySelectorAll('p').forEach(p=>finishTabs(p,sources.get(p)));
}

const highlights = (matchId: string) => '::highlight(' + matchId + '){background:#ffe156;color:#201900}' +
  '::highlight(' + matchId + '-active){background:#ff993b;color:#271000}';

/** Lectura con el motor nativo si el anfitrión lo ofrece; si no, o si falla, con el del navegador. */
export async function renderReading(bytes: Uint8Array, doc: Document, prefix: string, matchId: string, layout?: WordLayout) {
  // Los .doc antiguos se convierten a un .docx mínimo con reglas propias de espaciado.
  if (layout && doc.documentElement.getAttributeNS('urn:visor-universal:word','imported') !== 'binary') {
    try {
      const { page, css, fonts, nodes } = await layoutWord(layout,bytes,doc,prefix);
      const styles = element('div','reading-styles'), style = document.createElement('style');
      style.textContent = appearance + css + highlights(matchId);
      styles.append(style);
      return { page, styles, nodes, fonts, pages: page.querySelectorAll('section.uvdocx-doc').length };
    } catch (error) { console.warn('Motor de Word nativo no disponible para este documento:', error); }
  }
  return { ...await renderInBrowser(bytes,doc,prefix,matchId), fonts: '' };
}

async function renderInBrowser(bytes: Uint8Array, doc: Document, prefix: string, matchId: string) {
  const [marked,numbering,wordStyles] = await Promise.all([
    saveDocxEdits(bytes, normalizeBreaks(withBookmarks(doc, prefix))).then(markPageFields),
    ...['numbering','styles'].map(part=>JSZip.loadAsync(bytes).then(zip=>zip.file('word/'+part+'.xml')?.async('string')).then(xml=>xml?parseXml(xml):undefined).catch(()=>undefined)),
  ]);
  const { page, styles } = await render(marked);
  const css = document.createElement('style');
  css.textContent = appearance + lineRules + highlights(matchId);
  styles.append(css);
  const nodes = new Map<number, HTMLElement>();
  for (const anchor of page.querySelectorAll<HTMLElement>('[id^="' + prefix + '"]')) {
    const paragraph = anchor.closest<HTMLElement>('p');
    if (paragraph) nodes.set(Number(anchor.id.slice(prefix.length)), paragraph);
    anchor.remove();
  }
  normalizeTableHeaders(doc,nodes);
  const probe = element('div','measure');
  Object.assign(probe.style,{position:'fixed',left:'-100000px',top:'0',visibility:'hidden',pointerEvents:'none',width:'100%'});
  probe.attachShadow({mode:'open'}).append(styles,page);
  document.body.append(probe);
  try {
    await Promise.all([...page.querySelectorAll('img')].map(img=>img.decode().catch(()=>undefined)));
    // Force style and font selection before waiting for fonts used by the document.
    page.getBoundingClientRect();
    await document.fonts.ready;
    applyTableGrids(nodes,paragraphs(doc));
    applyNaturalHeights(page);
    polishInline(page,doc,nodes,numbering);
    applyParagraphGaps(nodes,paragraphs(doc),new WordStyles(wordStyles));
    paginateSections(page,trustsBreaks(doc) ? 24 : 1);
    fillPageFields(page);
  } finally { probe.remove(); }
  return { page, styles, nodes, pages: page.querySelectorAll('section.uvdocx-doc').length };
}

export async function standalone(bytes: Uint8Array, name: string, layout?: WordLayout) {
  const { doc } = await readDocx(bytes);
  const { page, styles, fonts } = await renderReading(bytes,doc,'uvdocx-export-paragraph-','uvdocx-export-hits',layout);
  const printSizes = [...page.querySelectorAll<HTMLElement>('section.uvdocx-doc')].map((sheet,index)=>{
    const size = [sheet.style.width,sheet.style.minHeight];
    if(!size.every(value=>/^\d+(?:\.\d+)?(?:px|pt|mm|cm|in)$/.test(value))) return '';
    const rule='uvdocx-sheet-'+index;
    sheet.style.setProperty('page',rule);
    return '@page '+rule+'{size:'+size.join(' ')+';margin:0}';
  }).join('');
  const css = fonts + Array.from(styles.querySelectorAll('style'), style => style.textContent ?? '').join('\n')
    .replace(/<\/style/gi, '<\\/style') + printSizes;
  return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:">' +
    '<title>' + escapeHtml(name) + '</title><style>' + css + `
html,body{margin:0;background:#f3f5f8}
.uvdocx-doc-wrapper{background:transparent}
@media print{
  @page{margin:0}
  html,body{background:white}
  .uvdocx-doc-wrapper{display:block;background:white;padding:0!important;width:auto!important;min-width:0!important}
  .uvdocx-doc-wrapper>section.uvdocx-doc{margin:0!important;box-shadow:none!important;break-after:page}
  .uvdocx-doc-wrapper>section.uvdocx-doc:last-child{break-after:auto}
}
</style></head><body>` + page.outerHTML + '</body></html>';
}





