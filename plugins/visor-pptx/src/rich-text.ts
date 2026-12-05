import { attr, child, children, element, num } from './xml';

export type InlineFormat = { bold?: boolean; italic?: boolean; underline?: boolean; sizePt?: number; color?: string; fontFamily?: string };
export type TextFormat = InlineFormat & { align?: string; bullet?: boolean };
export type Run = InlineFormat & {
  text: string;
  kind: 'text' | 'break';
  source?: Element;
  patch?: InlineFormat;
};
type Spacing = { value: number; unit: 'pt' | '%' };
export type Paragraph = {
  source?: Element;
  runs: Run[];
  align: string;
  bullet: 'char' | 'number' | 'none';
  level: number;
  spaceBefore?: Spacing;
  spaceAfter?: Spacing;
  lineSpacing?: Spacing;
  patch?: { align?: string; bullet?: boolean };
  ending?: Run;
};
export type Point = { paragraph: number; offset: number; forward?: boolean };
export type SelectionPoints = { anchor: Point; focus: Point };

const paragraphSources = new WeakMap<Node,Element>();
const runSources = new WeakMap<Node,Element>();
export const bindParagraph = (node: HTMLElement, source: Element) => paragraphSources.set(node,source);
export const bindRun = (node: HTMLElement, source: Element) => runSources.set(node,source);
const isMarker = (node: Node) => node instanceof Element && node.classList.contains('uvppt-bullet');
const isPlaceholder = (node: Node) => node instanceof Element && node.hasAttribute('data-uvppt-empty');
const isBreak = (node: Node) => node instanceof HTMLElement && node.tagName === 'BR';
const isParagraph = (node: Node) => node instanceof Element && node.classList.contains('uvppt-paragraph');

const alignment: Record<string,string> = {left:'l',start:'l',center:'ctr',right:'r',end:'r',justify:'just'};
const colorHex = (value: string) => {
  const match = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/.exec(value);
  return match ? '#'+match.slice(1,4).map(n => Number(n).toString(16).padStart(2,'0')).join('') : '#000000';
};
export function visibleFormat(node: HTMLElement): InlineFormat {
  const style = getComputedStyle(node);
  return {
    bold:style.fontWeight === 'bold' || Number(style.fontWeight) >= 600,
    italic:style.fontStyle === 'italic' || style.fontStyle.startsWith('oblique'),
    underline:style.textDecorationLine.split(' ').includes('underline'),
    sizePt:Math.round(parseFloat(style.fontSize)*75)/100,
    color:colorHex(style.color),
    fontFamily:style.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g,''),
  };
}
function spacing(source?: Element, css?: string): Spacing | undefined {
  const points = child(source,'spcPts'), percent = child(source,'spcPct');
  if (points) return { value:num(points,'val')/100, unit:'pt' };
  if (percent) return { value:num(percent,'val')/1000, unit:'%' };
  const parsed = css?.match(/^(-?[\d.]+)(pt|%|px)$/);
  if (parsed) return { value:Number(parsed[1])*(parsed[2] === 'px' ? .75 : 1),unit:parsed[2] === '%' ? '%' : 'pt' };
}

function readRuns(root: Node, fallback?: Element, styles = new Map<HTMLElement,InlineFormat>()): Run[] {
  const result: Run[] = [];
  function read(node: Node, source: Element | undefined, css?: HTMLElement) {
    if (isMarker(node) || isPlaceholder(node)) return;
    if (node instanceof HTMLElement) {
      source = runSources.get(node) ?? source;
      css = node;
      if (runSources.has(node) && node.tagName === 'SPAN' && !node.childNodes.length) {
        result.push({ ...visibleFormat(node),text:'',kind:'text',source });
      }
    }
    const kind = isBreak(node) ? 'break' : 'text';
    if (kind === 'break' || node.nodeType === Node.TEXT_NODE) {
      const text = kind === 'break' ? '\n' : node.textContent ?? '';
      if (!text) return;
      if (css && !styles.has(css)) styles.set(css,visibleFormat(css));
      result.push({ ...styles.get(css!),text,kind,source });
      return;
    }
    for (const item of node.childNodes) read(item,source,css);
  }
  read(root,fallback,root instanceof HTMLElement ? root : root.parentElement ?? undefined);
  return result;
}

export function domToParagraphs(container: HTMLElement, fallbackParagraphs: Element[]): Paragraph[] {
  const blocks = Array.from(container.childNodes);
  if (!blocks.length) blocks.push(container.ownerDocument.createTextNode(''));
  return blocks.map((block,index) => {
    const source = paragraphSources.get(block) ?? fallbackParagraphs[index];
    const props = child(source,'pPr');
    const marker = block instanceof Element ? Array.from(block.children).find(isMarker) : undefined;
    const bullet = marker ? (marker.getAttribute('data-uvppt-bullet') === 'number' ? 'number' : 'char') : 'none';
    const fallbackRun = children(source).find(run => run.localName === 'r');
    const runs = readRuns(block,paragraphSources.has(block) ? undefined : fallbackRun);
    const style = block instanceof HTMLElement ? block.style : undefined;
    const align = style && alignment[style.textAlign];
    return {
      source,runs,align:align ?? attr(props,'algn','l'),bullet,level:num(props,'lvl'),
      spaceBefore:spacing(child(props,'spcBef'),style?.marginTop),spaceAfter:spacing(child(props,'spcAft'),style?.marginBottom),
      lineSpacing:spacing(child(props,'lnSpc'),style?.lineHeight),
    };
  });
}

function length(node: Node): number {
  if (isMarker(node) || isPlaceholder(node)) return 0;
  if (isBreak(node)) return 1;
  if (node.nodeType === Node.TEXT_NODE) return node.textContent?.length ?? 0;
  return Array.from(node.childNodes).reduce((sum,item) => sum+length(item),0);
}
function pointAt(root: HTMLElement, node: Node, offset: number): Point {
  const blocks = Array.from<Node>(root.childNodes);
  if (node === root) {
    const block = blocks[offset];
    return block ? {paragraph:offset,offset:0,forward:true} : {paragraph:Math.max(0,blocks.length-1),offset:length(blocks.at(-1) ?? root)};
  }
  let block = node;
  while (block.parentNode && block.parentNode !== root) block = block.parentNode;
  const marker = node instanceof Element ? node.closest('.uvppt-bullet') : node.parentElement?.closest('.uvppt-bullet');
  if (marker) return {paragraph:Math.max(0,blocks.indexOf(block)),offset:0};
  const range = document.createRange();
  range.setStart(block,0);
  range.setEnd(node,offset);
  return {paragraph:Math.max(0,blocks.indexOf(block)),offset:length(range.cloneContents()),forward:offset === 0};
}
export function readSelection(root: HTMLElement, target?: StaticRange): SelectionPoints | undefined {
  if (target && root.contains(target.startContainer) && root.contains(target.endContainer)) {
    return {anchor:pointAt(root,target.startContainer,target.startOffset),focus:pointAt(root,target.endContainer,target.endOffset)};
  }
  const selection = root.ownerDocument.getSelection();
  if (!selection?.anchorNode || !selection.focusNode || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return undefined;
  return {anchor:pointAt(root,selection.anchorNode,selection.anchorOffset),focus:pointAt(root,selection.focusNode,selection.focusOffset)};
}
function domPoint(root: HTMLElement, point: Point): [Node,number] {
  const block = root.childNodes[Math.min(Math.max(0,point.paragraph),root.childNodes.length-1)] ?? root;
  if (block.nodeType === Node.TEXT_NODE) return [block,Math.min(point.offset,length(block))];
  if (!isParagraph(block)) return [block,0];
  let remaining = Math.max(0,point.offset);
  for (const [index,node] of Array.from(block.childNodes).entries()) {
    if (isMarker(node) || isPlaceholder(node)) continue;
    const size = length(node);
    if (isBreak(node)) {
      if (!remaining) return [block,index];
      if (remaining === 1 && !point.forward) return [block,index+1];
    } else if ((remaining < size || remaining === size && !point.forward) && node.firstChild?.nodeType === Node.TEXT_NODE) {
      return [node.firstChild,remaining];
    }
    remaining -= size;
  }
  const sentinel = Array.from(block.childNodes).findIndex(isPlaceholder);
  return [block,sentinel >= 0 ? sentinel : block.childNodes.length];
}
export function restoreSelection(root: HTMLElement, points: SelectionPoints, focus: boolean) {
  if (focus) root.focus({preventScroll:true});
  const [anchor,a] = domPoint(root,points.anchor);
  const [end,b] = domPoint(root,points.focus);
  root.ownerDocument.getSelection()?.setBaseAndExtent(anchor,a,end,b);
}

const compare = (a: Point,b: Point) => a.paragraph-b.paragraph || a.offset-b.offset;
export const collapsed = (selection: SelectionPoints) => compare(selection.anchor,selection.focus) === 0;
const sorted = ({anchor,focus}: SelectionPoints) => compare(anchor,focus) > 0 ? [focus,anchor] : [anchor,focus];
const textLength = (paragraph: Paragraph) => paragraph.runs.reduce((total,run) => total+run.text.length,0);
const asText = (paragraph: Paragraph) => paragraph.runs.map(run => run.text).join('');
export const caret = (point: Point): SelectionPoints => ({anchor:point,focus:point});

export function runAt(paragraph: Paragraph, offset: number, forward = false) {
  let end = 0;
  let previous: Run | undefined;
  for (const run of paragraph.runs) {
    end += run.text.length;
    if (run.kind === 'text') {
      if (offset < end || offset === end && !forward) return run;
      previous = run;
    }
  }
  return previous;
}
function sliceRuns(runs: Run[], start: number, end = Infinity) {
  let offset = 0;
  const slice: Run[] = [];
  for (const run of runs) {
    const from = Math.max(0,start-offset), to = Math.min(run.text.length,end-offset);
    if (from < to) slice.push(from === 0 && to === run.text.length ? run : { ...run,text:run.text.slice(from,to) });
    offset += run.text.length;
    if (offset >= end) break;
  }
  return slice;
}
function joinRuns(runs: Run[]) {
  const joined: Run[] = [];
  for (const run of runs) {
    const prior = joined.at(-1);
    if (prior?.kind === 'text' && run.kind === 'text' && prior.source === run.source &&
        prior.source?.localName !== 'fld' && JSON.stringify(prior.patch) === JSON.stringify(run.patch)) {
      joined[joined.length-1] = { ...prior,text:prior.text+run.text };
    } else joined.push(run);
  }
  return joined;
}

export function replaceSelection(paragraphs: Paragraph[], selection: SelectionPoints, value: string, soft = false,
    from?: Run) {
  const [start,end] = sorted(selection);
  const first = paragraphs[start.paragraph], last = paragraphs[end.paragraph];
  const leading = sliceRuns(first.runs,0,start.offset), trailing = sliceRuns(last.runs,end.offset);
  const style = from ?? runAt(first,start.offset,start.forward);
  const lines = soft ? [value] : value.split(/\r\n|\r|\n/);
  const blocks = lines.map((text,index) => {
    const inserted: Run[] = text ? [{
      ...style,
      source:style?.source?.localName === 'fld' ? child(style.source,'rPr') : style?.source,
      text,kind:soft ? 'break' : 'text',
    }] : [];
    const template = index > 0 && index === lines.length-1 && first !== last ? last : first;
    const runs = joinRuns([
      ...(index === 0 ? leading : []),...inserted,...(index === lines.length-1 ? trailing : []),
    ]);
    return { ...template,runs,ending:lines.length > 1 && !runs.length ? style : undefined };
  });
  const point = {paragraph:start.paragraph+blocks.length-1,offset:(lines.length === 1 ? start.offset : 0)+lines.at(-1)!.length};
  paragraphs.splice(start.paragraph,end.paragraph-start.paragraph+1,...blocks);
  return caret(point);
}

const graphemes = new Intl.Segmenter(undefined,{granularity:'grapheme'});
const words = new Intl.Segmenter(undefined,{granularity:'word'});
export function deletionSelection(paragraphs: Paragraph[], selection: SelectionPoints, backward: boolean, word: boolean) {
  if (!collapsed(selection)) return selection;
  const {paragraph,offset} = selection.focus;
  const text = asText(paragraphs[paragraph]);
  if (backward && offset === 0) {
    return paragraph ? {anchor:{paragraph:paragraph-1,offset:textLength(paragraphs[paragraph-1])},focus:selection.focus} : selection;
  }
  if (!backward && offset === text.length) {
    return paragraph < paragraphs.length-1 ? {anchor:selection.focus,focus:{paragraph:paragraph+1,offset:0}} : selection;
  }
  const segments = [...(word ? words : graphemes).segment(text)];
  const next = segments.find(segment => segment.index+segment.segment.length > offset);
  const previous = segments.reverse().find(segment => segment.index < offset);
  return {anchor:selection.anchor,focus:{paragraph,offset:backward ? previous?.index ?? 0 :
    next ? next.index+next.segment.length : text.length}};
}

export function applyTextFormat(paragraphs: Paragraph[], selection: SelectionPoints, format: TextFormat) {
  const [start,end] = sorted(selection);
  const {align,bullet,...inline} = format;
  const last = Math.max(start.paragraph,end.paragraph-(end.paragraph > start.paragraph && end.offset === 0 ? 1 : 0));
  for (let index = start.paragraph; index <= last; index++) {
    const paragraph = paragraphs[index];
    if (align !== undefined || bullet !== undefined) paragraph.patch = {align,bullet};
    if (!Object.keys(inline).length) continue;
    let a = index === start.paragraph ? start.offset : 0;
    let b = index === end.paragraph ? end.offset : textLength(paragraph);
    if (collapsed(selection)) {
      const run = runAt(paragraph,a,selection.focus.forward);
      if (!run) {
        paragraph.runs.push({kind:'text',text:'',patch:inline});
        continue;
      }
      a = 0;
      for (const item of paragraph.runs) {
        if (item === run) break;
        a += item.text.length;
      }
      b = a+run.text.length;
    }
    paragraph.runs = joinRuns([
      ...sliceRuns(paragraph.runs,0,a),
      ...sliceRuns(paragraph.runs,a,b).map(run => run.kind === 'text' ? { ...run,patch:{...run.patch,...inline} } : run),
      ...sliceRuns(paragraph.runs,b),
    ]);
  }
}

function runProperties(node: Element, format: InlineFormat) {
  if (format.bold !== undefined) node.setAttribute('b',format.bold ? '1' : '0');
  if (format.italic !== undefined) node.setAttribute('i',format.italic ? '1' : '0');
  if (format.underline !== undefined) node.setAttribute('u',format.underline ? 'sng' : 'none');
  if (format.sizePt !== undefined) node.setAttribute('sz',String(Math.round(format.sizePt*100)));
  if (format.color) {
    for (const fill of children(node)) if (fill.localName.endsWith('Fill')) fill.remove();
    const solid = element(node,'a:solidFill');
    const following = children(node).find(item => !['ln','solidFill'].includes(item.localName));
    if (following) node.insertBefore(solid,following);
    element(solid,'a:srgbClr',{val:format.color.slice(1).toUpperCase()});
  }
  if (format.fontFamily) {
    const font = child(node,'latin') ?? element(node,'a:latin');
    font.setAttribute('typeface',format.fontFamily);
  }
}

function paragraphProperties(paragraph: Element, patch: NonNullable<Paragraph['patch']>) {
  const props = child(paragraph,'pPr') ?? element(paragraph,'a:pPr');
  paragraph.prepend(props);
  if (patch.align) props.setAttribute('algn',patch.align);
  if (patch.bullet === undefined) return;
  for (const node of children(props)) {
    if (['buNone','buChar','buAutoNum','buBlip'].includes(node.localName)) node.remove();
  }
  const bullet = patch.bullet ? element(props,'a:buChar',{char:'•'}) : element(props,'a:buNone');
  const next = children(props).find(item => ['tabLst','defRPr','extLst'].includes(item.localName));
  if (next) props.insertBefore(bullet,next);
}

function writeRun(paragraph: Element,run: Run) {
  const source = run.source;
  const intactField = source?.localName === 'fld' && run.text === child(source,'t')?.textContent;
  const kind = run.kind === 'break' ? 'br' : intactField ? 'fld' : 'r';
  const node = source?.localName === kind ? source.cloneNode(true) as Element : element(paragraph,'a:'+kind);
  paragraph.append(node);
  if (source?.localName !== kind) copyRunProperties(node,'rPr',source);
  if (run.patch) {
    const props = child(node,'rPr') ?? element(node,'a:rPr');
    node.prepend(props);
    runProperties(props,run.patch);
  }
  if (kind !== 'br') {
    const text = child(node,'t') ?? element(node,'a:t');
    text.textContent = run.text;
  }
}

function copyRunProperties(parent: Element, name: string, source?: Element) {
  const props = source && (['rPr','endParaRPr'].includes(source.localName) ? source : child(source,'rPr'));
  const target = child(parent,name) ?? element(parent,'a:'+name);
  if (props) {
    for (const attribute of Array.from(target.attributes)) target.removeAttributeNode(attribute);
    for (const attribute of Array.from(props.attributes)) target.setAttributeNS(attribute.namespaceURI,attribute.name,attribute.value);
    target.replaceChildren(...Array.from(props.childNodes,node => node.cloneNode(true)));
  }
  return target;
}

export function writeParagraphs(body: Element, paragraphs: Paragraph[]) {
  for (const previous of children(body,'p')) previous.remove();
  for (const paragraph of paragraphs) {
    const node = paragraph.source ? paragraph.source.cloneNode(true) as Element : element(body,'a:p');
    body.append(node);
    for (const item of children(node)) if (['r','br','fld'].includes(item.localName)) item.remove();
    if (paragraph.patch) paragraphProperties(node,paragraph.patch);
    let end = child(node,'endParaRPr');
    if (paragraph.ending) {
      end = copyRunProperties(node,'endParaRPr',paragraph.ending.source);
      if (paragraph.ending.patch) runProperties(end,paragraph.ending.patch);
    }
    for (const run of paragraph.runs) {
      if (run.text || !run.patch) writeRun(node,run);
      else runProperties(end ?? element(node,'a:endParaRPr'),run.patch);
    }
    const ending = child(node,'endParaRPr');
    if (ending) node.append(ending);
  }
}
