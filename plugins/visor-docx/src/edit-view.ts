import { chain } from './page-split';
import type JSZip from 'jszip';
import { child, containing, paragraphs, parseXml, val, WORD, wordBody, wordElements, WordStyles } from './ooxml-editor';
import { element } from './dom';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const mime: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', tif: 'image/tiff',
};

export async function loadMedia(zip: JSZip) {
  const links = await zip.file('word/_rels/document.xml.rels')?.async('string');
  const media = new Map<string, string>();
  if (!links) return media;
  const rels = parseXml(links);
  await Promise.all([...rels.getElementsByTagNameNS('*', 'Relationship')].map(async link => {
    const target = link.getAttribute('Target') ?? '';
    const id = link.getAttribute('Id');
    if (!id || link.getAttribute('TargetMode') === 'External' || !link.getAttribute('Type')?.endsWith('/image')) return;
    const url = new URL(target, 'https://package.invalid/word/');
    if (url.origin !== 'https://package.invalid' || !url.pathname.startsWith('/word/media/')) return;
    const filename = decodeURIComponent(url.pathname.slice(1));
    const type = mime[filename.split('.').at(-1)?.toLowerCase() ?? ''];
    const entry = zip.file(filename);
    if (entry && type) media.set(id, 'data:' + type + ';base64,' + await entry.async('base64'));
  }));
  return media;
}

export type EditNodes = Map<number, HTMLElement>;
export function renderEdit(doc: Document, styles: WordStyles, media: Map<string, string>) {
  const nodes: EditNodes = new Map();
  const ids = new Map(paragraphs(doc).map((p, index) => [p, index]));
  const paper = element('article', 'edit-paper');
  const size = child(child(wordBody(doc), 'sectPr'), 'pgSz');
  const width = Number(val(size, 'w'));
  if (width > 0) paper.style.width = width / 15 + 'px';
  const margins = child(child(wordBody(doc), 'sectPr'), 'pgMar');
  for(const side of ['top','right','bottom','left']) {
    const n=Number(val(margins,side));
    if (Number.isFinite(n)) paper.style.setProperty('padding-'+side,Math.max(0,n)/15+'px');
  }

  function inline(parent: Element, owner: Element, into: HTMLElement) {
    for (const node of parent.children) {
      if (node.namespaceURI !== WORD) {
        inline(node, owner, into);
        continue;
      }
      switch (node.localName) {
        case 'pPr': case 'rPr': case 'del': case 'p': break;
        case 't': {
          const run = containing(node, 'r');
          if (!run) break;
          const span = document.createElement('span');
          const enabled = (name: string) => {
            const attr = styles.inline(owner, run, name);
            return attr !== undefined && !['0', 'false', 'off', 'none'].includes(attr);
          };
          const color = styles.inline(owner, run, 'color');
          const highlight = styles.inline(owner, run, 'highlight');
          if (styles.inline(owner,run,'b')!==undefined) span.style.fontWeight = enabled('b')?'700':'400';
          if (styles.inline(owner,run,'i')!==undefined) span.style.fontStyle = enabled('i')?'italic':'normal';
          if (enabled('caps')) span.style.textTransform='uppercase';
          if (enabled('smallCaps')) span.style.fontVariant='small-caps';
          const size=Number(styles.inline(owner,run,'sz'));
          if (size>0) span.style.fontSize=size/2+'pt';
          const font=styles.inline(owner,run,'rFonts','ascii')??styles.inline(owner,run,'rFonts','hAnsi');
          if (font) span.style.fontFamily=JSON.stringify(font);
          span.style.textDecorationLine = [enabled('u') ? 'underline' : '', enabled('strike') ? 'line-through' : ''].filter(Boolean).join(' ');
          if (color && /^[0-9a-f]{6}$/i.test(color)) span.style.color = '#' + color;
          if (highlight && /^[a-z]+$/i.test(highlight) && highlight !== 'none') span.style.backgroundColor = highlight;
          span.textContent = node.textContent;
          into.append(span);
          break;
        }
        case 'drawing': case 'pict': {
          const candidates = [...node.getElementsByTagNameNS('*', 'blip'), ...node.getElementsByTagNameNS('*', 'imagedata')];
          for (const entry of candidates) {
            const id = entry.getAttributeNS(REL, 'embed') ?? entry.getAttributeNS(REL, 'id');
            const uri = id && media.get(id);
            if (!uri) continue;
            const image = element('img', 'inline-image');
            image.src = uri;
            image.alt = node.getElementsByTagNameNS('*', 'docPr')[0]?.getAttribute('descr') || 'Imagen del documento';
            image.contentEditable = 'false';
            image.draggable = false;
            const extent = node.getElementsByTagNameNS('*', 'extent')[0];
            const width = Number(extent?.getAttribute('cx'));
            if (width > 0) image.style.width = width / 9525 + 'px';
            into.append(image);
          }
          break;
        }
        case 'tab': {
          const tab = element('span', 'inline-tab');
          tab.contentEditable = 'false';
          into.append(tab);
          break;
        }
        case 'br': case 'cr': into.append(document.createElement('br')); break;
        default: inline(node, owner, into);
      }
    }
  }

  function blocks(parent: Element, into: HTMLElement) {
    for (const node of parent.children) {
      if (node.namespaceURI !== WORD) continue;
      switch (node.localName) {
        case 'p': {
          const p = element('p', 'paragraph');
          const id = ids.get(node)!;
          const level = styles.heading(node);
          const props = child(node, 'pPr');
          const align = val(child(props, 'jc'));
          const list = child(props, 'numPr');
          const wrap = element('div', 'paragraph-wrap');
          if (list) {
            const marker = element('span', 'list-marker');
            marker.textContent = '•';
            marker.setAttribute('aria-hidden', 'true');
            wrap.style.marginInlineStart = (Number(val(child(list, 'ilvl'))) || 0) * 18 + 'px';
            wrap.append(marker);
          }
          if (level) p.dataset.heading = String(level);
          p.contentEditable = 'true';
          p.spellcheck = true;
          p.setAttribute('aria-label', (level ? 'Título ' + level : 'Párrafo') + ' ' + (id + 1));
          p.dataset.paragraph = String(id);
          const spacing = child(props,'spacing');
          for (const [attribute, side] of [['before','marginTop'],['after','marginBottom']] as const) {
            const value=Number(val(spacing,attribute));
            if(Number.isFinite(value))p.style[side]=value/15+'px';
          }
          if (align) p.style.textAlign = align === 'both' ? 'justify' : align;
          inline(node, node, p);
          wrap.append(p);
          into.append(wrap);
          nodes.set(id, p);
          break;
        }
        case 'tbl': {
          const table = element('table', 'edit-table');
          const tbody = document.createElement('tbody');
          const tableProps=child(node,'tblPr');
          const tableWidth=Number(val(child(tableProps,'tblW'),'w'));
          if(tableWidth>0&&val(child(tableProps,'tblW'),'type')==='dxa')table.style.width=tableWidth/15+'px';
          const grid=child(node,'tblGrid');
          if(grid){
            const cols=document.createElement('colgroup');
            for(const column of grid.children){
              const col=document.createElement('col');
              const width=Number(val(column,'w'));
              if(width>0)col.style.width=width/15+'px';
              cols.append(col);
            }
            table.append(cols);
          }
          for (const row of wordElements(node, 'tr').filter(item => containing(item, 'tbl') === node)) {
            const tr = document.createElement('tr');
            for (const cell of wordElements(row, 'tc').filter(item => containing(item, 'tr') === row)) {
              const td = document.createElement('td');
              const props=child(cell,'tcPr');
              td.colSpan = Number(val(child(props, 'gridSpan'))) || 1;
              const shading=val(child(props,'shd'),'fill');
              if(shading&&/^[0-9a-f]{6}$/i.test(shading))td.style.backgroundColor='#'+shading;
              const vertical=val(child(props,'vAlign'));
              if(vertical)td.style.verticalAlign=vertical==='center'?'middle':vertical;
              const borders=child(props,'tcBorders');
              for(const side of ['top','left','bottom','right']){
                const padding=Number(val(child(child(props,'tcMar'),side),'w')??val(child(child(tableProps,'tblCellMar'),side),'w'));
                if(Number.isFinite(padding)) td.style.setProperty('padding-'+side,padding/15+'px');
                const edge=child(borders,side)??child(child(tableProps,'tblBorders'),side);
                const type=val(edge),color=val(edge,'color'), width=(Number(val(edge,'sz'))||8)/8;
                if(type&&type!=='none'&&type!=='nil'){
                  const css=['dotted','dashed','double'].includes(type)?type:'solid';
                  td.style.setProperty('border-'+side,width+'pt '+css+' '+(color&&/^[0-9a-f]{6}$/i.test(color)?'#'+color:'#000'));
                }
              }
              blocks(cell, td);
              tr.append(td);
            }
            tbody.append(tr);
          }
          table.append(tbody);
          into.append(table);
          break;
        }
        case 'sdt': {
          const content = child(node, 'sdtContent');
          if (content) blocks(content, into);
          break;
        }
        case 'customXml': case 'ins': blocks(node, into); break;
      }
    }
  }
  blocks(wordBody(doc), paper);
  return { paper, nodes };
}

export function textRange(root: HTMLElement, from: number, to: number) {
  const result = document.createRange();
  let offset = 0;
  let start = false;
  for (const part of chain(root)) {
  const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT, {
    acceptNode: node => {
      const parent = node.parentElement;
      return parent?.closest('p') !== part || parent?.closest('[contenteditable="false"],[aria-hidden="true"],svg') ?
        NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    },
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (!start && from <= offset + length) {
      result.setStart(node, Math.max(0, from - offset));
      start = true;
    }
    if (to <= offset + length) {
      result.setEnd(node, Math.max(0, to - offset));
      return start ? result : undefined;
    }
    offset += length;
  }
  }
  if (!offset && from === 0 && to === 0) {
    result.selectNodeContents(root);
    result.collapse(false);
    return result;
  }
}

export function selectionOffsets(root: HTMLElement, range: Range) {
  const prefix = document.createRange();
  prefix.selectNodeContents(root);
  prefix.setEnd(range.startContainer, range.startOffset);
  const from = prefix.toString().length;
  return { from, to: from + range.toString().length };
}



