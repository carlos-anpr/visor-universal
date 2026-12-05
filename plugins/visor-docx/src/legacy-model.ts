import JSZip from 'jszip';
import { escapeHtml } from './dom';
import { WORD } from './ooxml-editor';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006/relationships';
export interface RunFormat {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  size?: number;
  color?: string;
  href?: string;
  font?: string;
  fontAnsi?: string;
  caps?: boolean;
  smallCaps?: boolean;
  highlight?: string;
  shade?: string;
  image?: Picture;
}
export interface Run extends RunFormat { text: string }
export interface Paragraph {
  kind: 'paragraph';
  runs: Run[];
  heading?: number;
  align?: 'left' | 'center' | 'right' | 'both';
  list?: 'bullet' | 'number';
  level?: number;
  numbering?: { id: number; definition: ListLevel };
  pageBreakBefore?: boolean;
  tabs?: TabStop[];
  indent?: { left?: number; right?: number; first?: number };
  spacing?: { before?: number; after?: number; line?: number; rule?: string; beforeAuto?: boolean; afterAuto?: boolean };
  borders?: Borders;
  shading?: string;
}
const bulletSymbols: Record<string,string> = { '\uf0b7':'•','\uf0a7':'▪','\uf0d8':'➢','\uf06f':'◦','\uf0a1':'◦',o:'◦' };
export const bulletGlyph = (text: string) => bulletSymbols[text] ?? (/[\uE000-\uF8FF]/u.test(text)?'•':text||'•');
export interface ListLevel { format: string; label: string; start: number; left?: number; first?: number }
export interface TabStop { at: number; type: string; leader?: string }
export interface Border { style: string; color?: string; size?: number }
export type Edge = 'top' | 'left' | 'bottom' | 'right' | 'insideH' | 'insideV' | 'tl2br' | 'tr2bl';
export type Borders = Partial<Record<Edge, Border>>;
export interface CellFormat { borders?: Borders; shading?: string; merge?: 'restart' | 'continue'; vertical?: string; margins?: RowFormat['margins']; skip?: boolean; span?: number }
export interface RowFormat { widths?: number[]; borders?: Borders; cells?: CellFormat[]; margins?: Partial<Record<'top' | 'left' | 'bottom' | 'right', number>>; indent?: number; height?: number; shading?: string }
export interface Picture { bytes: Uint8Array; ext: 'png' | 'jpg' | 'gif' | 'bmp'; width: number; height: number }
export interface WordLayout { defaults?: { paragraph: Paragraph['spacing']; char: RunFormat }; header?: Block[]; footer?: Block[]; page?: Partial<Record<'width'|'height'|'left'|'right'|'top'|'bottom'|'header'|'footer',number>> }
export interface Table { kind: 'table'; rows: Block[][][]; formats?: RowFormat[] }
export type Block = Paragraph | Table;

export const paragraph = (runs: Run[] = []): Paragraph => ({ kind: 'paragraph', runs });

export function safeLink(text: string | null | undefined) {
  if (!text) return;
  try {
    const url = new URL(text.trim());
    if (['http:', 'https:', 'mailto:'].includes(url.protocol)) return url.href;
  } catch { /* Relative and local targets are kept as text. */ }
}

export function appendRun(runs: Run[], text: string, format: RunFormat = {}) {
  if (!text) return;
  const previous = runs.at(-1);
  if (previous && previous.bold === format.bold && previous.italic === format.italic &&
      previous.underline === format.underline && previous.strike === format.strike &&
      previous.size === format.size && previous.color === format.color && previous.href === format.href &&
      previous.font === format.font && previous.fontAnsi === format.fontAnsi && previous.caps === format.caps &&
      previous.smallCaps === format.smallCaps && previous.highlight === format.highlight && previous.shade === format.shade && !previous.image && !format.image) {
    previous.text += text;
  } else runs.push({ ...format, text });
}

const alignment = new Set(['left', 'center', 'right', 'both']);
const property = (tag: string, value: string | number) => '<w:' + tag + ' w:val="' + value + '"/>';

const edges = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV', 'tl2br', 'tr2bl'] as const;
const hex = (color?: string) => /^[0-9a-f]{6}$/i.test(color ?? '') ? color : undefined;
function borders(tag: string, values: Borders = {}, defaults = false) {
  const xml = edges.map((edge, index) => {
    const border = values[edge];
    if (!border && (!defaults || index > 5)) return '';
    return '<w:' + edge + ' w:val="' + (border?.style ?? 'none') + '"' +
      (border?.size ? ' w:sz="' + border.size + '"' : '') +
      (hex(border?.color) ? ' w:color="' + border!.color + '"' : '') + '/>';
  }).join('');
  return xml ? '<w:' + tag + '>' + xml + '</w:' + tag + '>' : '';
}
const shade = (color?: string) => hex(color) ? '<w:shd w:val="clear" w:color="auto" w:fill="' + color + '"/>' : '';
const attrs = (values: Record<string, string | number | undefined>) => Object.entries(values)
  .filter(([, value]) => value !== undefined).map(([name,value]) => ' w:' + name + '="' + escapeHtml(String(value)) + '"').join('');
const drawingNs = ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"' +
  ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

export async function makeDocx(blocks: Block[], layout: WordLayout = {}): Promise<Uint8Array> {
  const zip = new JSZip();
  let links = new Map<string, string>();
  let images = new Map<Picture, { id: string; file: string; number: number }>();
  const imageTypes = new Set<string>();
  let imageNumber = 0;
  let sectionReferences = '';
  const numberingStyles = new Map<number,Map<number,ListLevel>>();
  const usesNumbering = () => numberingStyles.size > 0;

  function drawing(image: Picture) {
    let entry = images.get(image);
    if (!entry) {
      const number = ++imageNumber;
      const file = 'media/image' + number + '.' + image.ext;
      entry = { id: 'rIdImage' + number, file, number };
      images.set(image, entry);
      zip.file('word/' + file, image.bytes);
      imageTypes.add(image.ext);
    }
    const size = ' cx="' + image.width + '" cy="' + image.height + '"';
    return '<w:drawing><wp:inline><wp:extent' + size + '/><wp:docPr id="' + entry.number +
      '" name="Imagen ' + entry.number + '"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="Imagen"/><pic:cNvPicPr/></pic:nvPicPr>' +
      '<pic:blipFill><a:blip r:embed="' + entry.id + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
      '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext' + size +
      '/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>';
  }

  function run(item: Run) {
    const specs = [
      item.font || item.fontAnsi ? '<w:rFonts' + attrs({ ascii: item.font ?? item.fontAnsi, hAnsi: item.fontAnsi ?? item.font }) + '/>' : '',
      item.bold === undefined ? '' : property('b', item.bold ? 1 : 0),
      item.italic === undefined ? '' : property('i', item.italic ? 1 : 0),
      item.caps === undefined ? '' : property('caps', item.caps ? 1 : 0),
      item.smallCaps === undefined ? '' : property('smallCaps', item.smallCaps ? 1 : 0),
      item.strike === undefined ? '' : property('strike', item.strike ? 1 : 0),
      /^[0-9a-f]{6}$/i.test(item.color ?? '') ? property('color', item.color!) : '',
      item.size ? property('sz', Math.max(2, Math.min(3276, Math.round(item.size)))) : '',
      item.highlight ? property('highlight', item.highlight) : '',
      item.underline === undefined ? '' : property('u', item.underline ? 'single' : 'none'),
      shade(item.shade),
    ].join('');
    const content = item.text.replace(/[\u0000-\u0008\u000e-\u001f\ufffe\uffff]/g, '').split(/([\n\r\t\x0b\x0c])/)
      .filter(Boolean).map(piece => {
        if (piece === '\t') return '<w:tab/>';
        if (piece === '\x0c') return '<w:br w:type="page"/>';
        if (/^[\n\r\x0b]$/.test(piece)) return '<w:br/>';
        return '<w:t xml:space="preserve">' + escapeHtml(piece) + '</w:t>';
      }).join('');
    const xml = '<w:r>' + (specs ? '<w:rPr>' + specs + '</w:rPr>' : '') + content + (item.image ? drawing(item.image) : '') + '</w:r>';
    const link = safeLink(item.href);
    if (!link) return xml;
    let id = links.get(link);
    if (!id) { id = 'rIdLink' + (links.size + 1); links.set(link, id); }
    return '<w:hyperlink r:id="' + id + '">' + xml + '</w:hyperlink>';
  }

  function build(items: Block[]): string {
    return items.map(block => {
      if (block.kind === 'paragraph') {
        const heading = block.heading && Math.min(9, Math.max(1, Math.floor(block.heading)));
        let numbering = '';
        if (block.list) {
          const level = Math.max(0, Math.min(8, block.level ?? 0));
          const id = block.numbering ? block.numbering.id + 2 : block.list === 'number' ? 2 : 1;
          if (!numberingStyles.has(id)) numberingStyles.set(id,new Map());
          numberingStyles.get(id)!.set(level,block.numbering?.definition ?? {
            format:block.list==='number'?'decimal':'bullet',label:block.list==='number'?'%'+(level+1)+'.':'•',start:1,
          });
          numbering = '<w:numPr>' + property('ilvl',level) + property('numId',id) + '</w:numPr>';
        }
        const indent = block.indent;
        const tabs = block.tabs?.length ? '<w:tabs>' + block.tabs.map(tab=>'<w:tab'+attrs({val:tab.type,pos:tab.at,leader:tab.leader})+'/>').join('') + '</w:tabs>' : '';
        const spacing = block.spacing;
        const props = (heading ? property('pStyle', 'Heading' + heading) : '') + (block.pageBreakBefore?'<w:pageBreakBefore/>':'') + numbering +
          borders('pBdr', block.borders) + shade(block.shading) + tabs +
          (spacing || layout.defaults ? '<w:spacing' + attrs({ before: spacing?.before ?? 0, after: spacing?.after ?? 0,
            line: spacing?.line,lineRule: spacing?.rule,beforeAutospacing:spacing?.beforeAuto?1:undefined,afterAutospacing:spacing?.afterAuto?1:undefined }) + '/>' : '') +
          (indent ? '<w:ind' + attrs({ left: indent.left, right: indent.right,
            firstLine: indent.first !== undefined && indent.first >= 0 ? indent.first : undefined,
            hanging: indent.first !== undefined && indent.first < 0 ? -indent.first : undefined }) + '/>' : '') +
          (block.align && alignment.has(block.align) ? property('jc', block.align) : '');
        return '<w:p>' + (props ? '<w:pPr>' + props + '</w:pPr>' : '') + block.runs.map(run).join('') + '</w:p>';
      }
      const cols = block.rows.reduce((max, row) => Math.max(max, row.length), 0);
      if (!cols) return '';
      const table = block.formats?.find(format => format.widths?.length === cols) ?? block.formats?.[0];
      const rowWidths = block.rows.map((row, i) => {
        const actual = block.formats?.[i]?.widths;
        if (actual?.length === row.length) return actual;
        if (actual && actual.length > row.length) return actual;
        const count = Math.max(row.length,actual?.length ?? 0,1);
        return Array.from({length:count},(_,col)=>actual?.[col] ?? table?.widths?.[col] ?? Math.floor(9000/count));
      });
      const rowBounds = rowWidths.map(widths => widths.reduce((bounds,width)=>[...bounds,bounds.at(-1)!+width],[0]));
      const grid = [...new Set(rowBounds.flat())].sort((a,b)=>a-b);
      const full = grid.at(-1) ?? 9000;
      const columnWidths = grid.slice(1).map((right,i)=>right-grid[i]);
      const tableMargins = { top: 0, left: 108, bottom: 0, right: 108, ...table?.margins };
      const margins = (values: RowFormat['margins']) => Object.entries(values ?? {}).map(([side, amount]) => '<w:' + side + ' w:w="' + amount + '" w:type="dxa"/>').join('');
      const box = margins(tableMargins);
      return '<w:tbl><w:tblPr><w:tblW w:w="' + full + '" w:type="dxa"/>' +
        (table?.indent !== undefined ? '<w:tblInd w:w="' + table.indent + '" w:type="dxa"/>' : '') +
        borders('tblBorders', table?.borders, true) + shade(table?.shading) + '<w:tblLayout w:type="fixed"/><w:tblCellMar>' + box + '</w:tblCellMar></w:tblPr><w:tblGrid>' +
        columnWidths.map(width=>'<w:gridCol w:w="' + width + '"/>').join('') + '</w:tblGrid>' +
        block.rows.map((row, rowIndex) => {
          const format = block.formats?.[rowIndex];
          const bounds = rowBounds[rowIndex];
          const count = bounds.length - 1;
          const trailing = grid.length - 1 - grid.indexOf(bounds.at(-1)!);
          const height = format?.height;
          const rowProps = (trailing ? property('gridAfter',trailing) : '') +
            (height ? '<w:trHeight w:val="' + Math.abs(height) + '" w:hRule="' + (height<0?'exact':'atLeast') + '"/>' : '');
          return '<w:tr>' + (rowProps ? '<w:trPr>' + rowProps + '</w:trPr>' : '') + Array.from({ length: count }, (_, i) => {
            const cell = format?.cells?.[i];
            if (cell?.skip) return '';
            const span = Math.min(count-i,cell?.span ?? 1);
            const size = bounds[i+span]-bounds[i];
            const gridSpan = grid.indexOf(bounds[i+span])-grid.indexOf(bounds[i]);
            const content = row.slice(i,i+span).flat();
            const inherited = format?.borders;
            const effective = { ...(inherited && {
              top: rowIndex ? inherited.insideH : inherited.top,
              left: i ? inherited.insideV : inherited.left,
              bottom: rowIndex === block.rows.length - 1 ? inherited.bottom : inherited.insideH,
              right: i + span === count ? inherited.right : inherited.insideV,
            }), ...cell?.borders };
            return '<w:tc><w:tcPr><w:tcW w:w="' + size + '" w:type="dxa"/>' +
              (gridSpan > 1 ? property('gridSpan', gridSpan) : '') +
              (cell?.merge ? property('vMerge', cell.merge) : '') + borders('tcBorders', effective) + shade(cell?.shading) +
              (cell?.margins ? '<w:tcMar>'+margins(cell.margins)+'</w:tcMar>' : '') + (cell?.vertical ? property('vAlign',cell.vertical) : '') +
              '</w:tcPr>' + build(content) + (!content.length || content.at(-1)?.kind !== 'paragraph' ? '<w:p/>' : '') + '</w:tc>';
          }).join('') + '</w:tr>';
        }).join('') + '</w:tbl>';
    }).join('');
  }

  function relationships() {
    return Array.from(links, ([target, id]) => '<Relationship Id="' +
      id + '" Type="' + REL + '/hyperlink" Target="' + escapeHtml(target) + '" TargetMode="External"/>').join('') +
      Array.from(images.values(), image => '<Relationship Id="' + image.id +
        '" Type="' + REL + '/image" Target="' + image.file + '"/>').join('');
  }
  const stories = ['header', 'footer'] as const;
  const body = build(blocks) || '<w:p/>';
  const mainRelationships = relationships();
  for (const story of stories) {
    const content = layout[story];
    if (!content?.length) continue;
    links = new Map();
    images = new Map();
    const tag = story === 'header' ? 'hdr' : 'ftr';
    zip.file('word/' + story + '1.xml', '<w:' + tag + ' xmlns:w="' + WORD + '" xmlns:r="' + REL + '"' +
      drawingNs + '>' + build(content) + '</w:' + tag + '>');
    const rels = relationships();
    if (rels) zip.file('word/_rels/' + story + '1.xml.rels', '<Relationships xmlns="' + PACKAGE + '">' + rels + '</Relationships>');
    sectionReferences += '<w:' + story + 'Reference w:type="default" r:id="rId' + story + '"/>';
  }
  const page = { width: 11906, height: 16838, top: 1080, right: 1080, bottom: 1080, left: 1080, header: 540, footer: 540, ...layout.page };
  const contentType = (name: string, type: string) => '<Override PartName="/word/' + name +
    '.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.' + type + '+xml"/>';
  zip.file('[Content_Types].xml', '<Types xmlns="' + PACKAGE.replace('/relationships', '/content-types') + '">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' + contentType('document', 'document.main') +
    contentType('styles', 'styles') + (usesNumbering() ? contentType('numbering', 'numbering') : '') +
    stories.filter(story => layout[story]?.length).map(story => contentType(story + '1', story)).join('') +
    Array.from(imageTypes, ext => '<Default Extension="' + ext + '" ContentType="image/' + (ext === 'jpg' ? 'jpeg' : ext) + '"/>').join('') + '</Types>');
  zip.file('_rels/.rels', '<Relationships xmlns="' + PACKAGE + '"><Relationship Id="rId1" Type="' +
    REL + '/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/_rels/document.xml.rels', '<Relationships xmlns="' + PACKAGE + '"><Relationship Id="rIdStyles" Type="' +
    REL + '/styles" Target="styles.xml"/>' + (usesNumbering() ? '<Relationship Id="rIdNumbering" Type="' + REL +
    '/numbering" Target="numbering.xml"/>' : '') + mainRelationships +
    stories.filter(story => layout[story]?.length).map(story => '<Relationship Id="rId' + story + '" Type="' +
      REL + '/' + story + '" Target="' + story + '1.xml"/>').join('') + '</Relationships>');
  zip.file('word/document.xml', '<w:document xmlns:w="' + WORD + '" xmlns:r="' + REL + '"' + drawingNs +
    (layout.defaults ? ' xmlns:uv="urn:visor-universal:word" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable="uv" uv:imported="binary"' : '') + '><w:body>' + body +
    '<w:sectPr>' + sectionReferences + '<w:pgSz' + attrs({ w: page.width, h: page.height }) +
    '/><w:pgMar' + attrs({ top: page.top, right: page.right, bottom: page.bottom, left: page.left,
      header: page.header, footer: page.footer, gutter: 0 }) + '/></w:sectPr></w:body></w:document>');
  const normal=layout.defaults;
  const chars=normal?.char;
  const normalSpacing=normal?.paragraph;
  const normalP='<w:spacing'+attrs({before:normalSpacing?.before??0,after:normalSpacing?.after??0,
    line:normalSpacing?.line,lineRule:normalSpacing?.rule})+'/>';
  const normalR='<w:rFonts'+attrs({ascii:chars?.font??'Calibri',hAnsi:chars?.fontAnsi??chars?.font??'Calibri'})+'/>'+
    property('sz',chars?.size??22)+(hex(chars?.color)?property('color',chars!.color!):'');
  zip.file('word/styles.xml', '<w:styles xmlns:w="' + WORD + '">' +
    '<w:docDefaults><w:rPrDefault><w:rPr>'+normalR+'</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>'+normalP+
    '</w:pPr></w:pPrDefault></w:docDefaults>'+
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>' +
    '<w:pPr>'+normalP+'</w:pPr><w:rPr>'+normalR+'</w:rPr></w:style>' +
    Array.from({ length: 9 }, (_, i) => '<w:style w:type="paragraph" w:styleId="Heading' + (i + 1) +
      '"><w:name w:val="heading ' + (i + 1) + '"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/>' +
      '<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/>' + property('outlineLvl', i) + '</w:pPr>' +
      '<w:rPr><w:b/>' + property('color', '18395C') + property('sz', Math.max(22, 38 - i * 4)) + '</w:rPr></w:style>').join('') + '</w:styles>');
  if (usesNumbering()) {
    const styles=[...numberingStyles];
    zip.file('word/numbering.xml','<w:numbering xmlns:w="'+WORD+'">'+styles.map(([id,levels])=>
      '<w:abstractNum w:abstractNumId="'+id+'"><w:multiLevelType w:val="multilevel"/>'+
      Array.from({length:Math.max(...levels.keys())+1},(_,i)=>{
        const level=levels.get(i) ?? {format:'bullet',label:'•',start:1};
        const left=level.left??360*(i+1),first=level.first??-240;
        return '<w:lvl w:ilvl="'+i+'">'+property('start',level.start)+property('numFmt',level.format)+property('suff','tab')+
          '<w:lvlText'+attrs({val:level.label})+'/>'+property('lvlJc','left')+
          '<w:pPr><w:tabs><w:tab'+attrs({val:'num',pos:left})+'/></w:tabs><w:ind'+attrs({left,
            hanging:first<0?-first:undefined,firstLine:first>=0?first:undefined})+'/></w:pPr></w:lvl>';
      }).join('')+'</w:abstractNum>').join('')+
      styles.map(([id])=>'<w:num w:numId="'+id+'">'+property('abstractNumId',id)+'</w:num>').join('')+'</w:numbering>');
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}







