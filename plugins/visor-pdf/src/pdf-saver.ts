import { degrees, LineCapStyle, PDFDocument, PDFName, rgb, StandardFonts } from 'pdf-lib';

export interface Point { x: number; y: number }
export type Tool = 'read' | 'text' | 'cover' | 'highlight' | 'ink' | 'note';
export interface Mark {
  id: number;
  kind: Exclude<Tool, 'read'>;
  points: Point[];
  angle: number;
  color: string;
  size: number;
  text: string;
}
export interface EditPage {
  id: number;
  source: number;
  index: number;
  rotation: number;
  marks: Mark[];
  width: number;
  height: number;
}
export interface PdfEditState {
  pages: EditPage[];
  attachments: Uint8Array[];
}
export const rotation = (angle: number) => ((angle % 360) + 360) % 360;

export async function applyEditsToPdf(originalBytes: Uint8Array, state: PdfEditState): Promise<Uint8Array> {
  const sources = await Promise.all([originalBytes, ...state.attachments].map(bytes => PDFDocument.load(bytes)));
  const output = sources[0];
  const originals = output.getPages();
  const used = new Set(state.pages.filter(page => page.source === 0).map(page => page.index));
  const copyGroups = new Map<number, number[]>();
  for (const page of state.pages) {
    if (page.source <= 0) continue;
    const group = copyGroups.get(page.source);
    if (group) group.push(page.index);
    else copyGroups.set(page.source, [page.index]);
  }
  const copies = new Map<number, Awaited<ReturnType<PDFDocument['copyPages']>>>();
  for (const [source, indices] of copyGroups) {
    copies.set(source, await output.copyPages(sources[source], indices));
  }
  // Rearrange page-tree entries while retaining original page references for bookmarks and links.
  for (let index = originals.length - 1; index >= 0; index--) {
    if (!used.has(index)) output.removePage(index);
  }
  const ordered = originals.filter((_, index) => used.has(index));
  const font = await output.embedFont(StandardFonts.Helvetica);
  const winAnsi = (value: string) => Array.from(value, char => {
    try { font.encodeText(char); return char; } catch { return '?'; }
  }).join('');

  for (const [index, entry] of state.pages.entries()) {
    let page;
    if (entry.source === -1) {
      page = output.insertPage(index, [entry.width, entry.height]);
      ordered.splice(index, 0, page);
    } else if (entry.source > 0) {
      page = output.insertPage(index, copies.get(entry.source)!.shift()!);
      ordered.splice(index, 0, page);
    } else {
      page = originals[entry.index];
      const position = ordered.indexOf(page);
      if (position !== index) {
        for (const name of ['MediaBox', 'CropBox', 'Rotate', 'Resources']) {
          const key = PDFName.of(name);
          const value = page.node.getInheritableAttribute(key);
          if (value) page.node.set(key, value);
        }
        output.removePage(position);
        output.insertPage(index, page);
        ordered.splice(position, 1);
        ordered.splice(index, 0, page);
      }
    }
    page.setRotation(degrees(rotation(page.getRotation().angle + entry.rotation)));
    for (const mark of entry.marks) {
      const [a, b = a] = mark.points;
      const number = Number.parseInt(mark.color.slice(1), 16);
      const color = rgb((number >> 16) / 255, ((number >> 8) & 255) / 255, (number & 255) / 255);
      if (mark.kind === 'cover' || mark.kind === 'highlight') {
        page.drawRectangle({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
          width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y), color,
          opacity: mark.kind === 'highlight' ? 0.35 : 1 });
      } else if (mark.kind === 'ink') {
        for (let i = 1; i < mark.points.length; i++) {
          page.drawLine({ start: mark.points[i - 1], end: mark.points[i],
            thickness: mark.size, color, lineCap: LineCapStyle.Round });
        }
      } else {
        const angle = mark.angle * Math.PI / 180;
        const size = mark.kind === 'note' ? 12 : mark.size;
        const lines = mark.text.split(/\r?\n/).map(line => winAnsi(line.replaceAll('\t', '    ')));
        const offset = (right: number, down: number) => ({
          x: a.x + Math.cos(angle) * right + Math.sin(angle) * down,
          y: a.y + Math.sin(angle) * right - Math.cos(angle) * down,
        });
        if (mark.kind === 'note') {
          page.drawRectangle({ ...offset(0, lines.length * 15 + 8),
            width: Math.max(24, ...lines.map(line => font.widthOfTextAtSize(line, size))) + 8,
            height: lines.length * 15 + 8, rotate: degrees(mark.angle), color: rgb(1, 0.94, 0.58) });
        }
        lines.forEach((line, i) => page.drawText(line, {
          ...offset(mark.kind === 'note' ? 4 : 0, size + i * size * 1.25),
          size, font, rotate: degrees(mark.angle), color,
        }));
      }
    }
  }
  return output.save();
}
