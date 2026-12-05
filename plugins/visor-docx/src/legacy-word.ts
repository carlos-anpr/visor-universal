import JSZip from 'jszip';
import { parseBinaryWord } from './doc-binary';
import { makeDocx } from './legacy-model';
import { parseMarkup, textEncoding } from './markup-word';
import { asByteString, parseRtf } from './rtf-word';

export type WordFormat = 'docx' | 'doc' | 'rtf' | 'html' | 'mhtml' | 'wordml';
export interface PreparedWord { format: WordFormat; bytes: Uint8Array }
const zipSignature = [0x50, 0x4b, 3, 4];
const compoundSignature = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const startsWith = (bytes: Uint8Array, magic: number[]) => magic.every((byte, i) => bytes[i] === byte);

export async function prepareWord(bytes: Uint8Array): Promise<PreparedWord> {
  if (startsWith(bytes, zipSignature)) {
    const zip = await JSZip.loadAsync(bytes).catch(() => undefined);
    if (!zip?.file('word/document.xml')) throw new Error('El archivo ZIP no contiene un documento Word DOCX.');
    return { format: 'docx', bytes };
  }
  if (startsWith(bytes, compoundSignature)) {
    const { blocks, layout } = parseBinaryWord(bytes);
    return { format: 'doc', bytes: await makeDocx(blocks, layout) };
  }
  const encoding = textEncoding(bytes);
  const marker = encoding?.startsWith('utf-16') ?
    new TextDecoder(encoding).decode(bytes.subarray(0, 256)) :
    asByteString(bytes.subarray(encoding === 'utf-8' ? 3 : 0, 256));
  if (/^\s*\{\\rtf\d+\b/i.test(marker)) {
    const source = encoding?.startsWith('utf-16') ? new TextDecoder(encoding).decode(bytes) :
      asByteString(bytes.subarray(encoding === 'utf-8' ? 3 : 0));
    return { format: 'rtf', bytes: await makeDocx(parseRtf(source.trim())) };
  }
  const { format, blocks } = parseMarkup(bytes);
  return { format, bytes: await makeDocx(blocks) };
}

