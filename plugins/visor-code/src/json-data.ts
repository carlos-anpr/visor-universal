import { createScanner, parseTree, type Node as JsonNode, type ParseError, format as jsonFormat, applyEdits } from 'jsonc-parser';
import type { DataNode, DataResult } from './data-types.ts';
import { pathKey } from './object-tree.ts';

const jsonMessages: Record<number, string> = {
  1: 'Símbolo no válido.', 2: 'Número no válido.', 3: 'Se esperaba un nombre de propiedad entre comillas.',
  4: 'Se esperaba un valor.', 5: 'Se esperaba dos puntos.', 6: 'Se esperaba una coma.',
  7: 'Falta la llave de cierre.', 8: 'Falta el corchete de cierre.', 9: 'Hay contenido después del valor principal.',
  10: 'Los comentarios requieren el modo JSON con comentarios.', 11: 'Comentario sin cerrar.',
  12: 'Cadena sin cerrar.', 13: 'Número incompleto.', 14: 'Carácter Unicode no válido.',
  15: 'Secuencia de escape no válida.', 16: 'Carácter no válido.',
};
function location(text: string, offset: number) {
  const before = text.slice(0, offset);
  return { line: before.split('\n').length, column: offset - before.lastIndexOf('\n') };
}
export function jsonData(text: string, comments: boolean) {
  const errors: ParseError[] = [];
  const root = parseTree(text, errors, { allowTrailingComma: comments, disallowComments: !comments });
  const first = errors[0];
  return first || !root ? { error: { ...location(text, first?.offset ?? 0), text: jsonMessages[first?.error ?? 4] ?? 'JSON no válido.' } } as const
    : { root } as const;
}

function jsonTree(node: JsonNode, source: string, path = '$', key = 'raíz'): DataNode {
  const raw = () => source.slice(node.offset, node.offset + node.length);
  const list = node.children ?? [];
  if (node.type === 'array' || node.type === 'object') {
    const array = node.type === 'array';
    return {
      key, path, type: node.type, label: array ? '[' + list.length + ']' : '{' + list.length + '}', count: list.length, copy: raw,
      children: () => list.map((item, index) => {
        if (array) return jsonTree(item, source, path + '[' + index + ']', String(index));
        const [name, value] = item.children!;
        return jsonTree(value, source, path + pathKey(name.value), name.value);
      }),
    };
  }
  const type = node.type === 'property' ? 'string' : node.type;
  return { key, path, type, label: raw(), copy: type === 'string' ? () => String(node.value) : raw };
}

function jsonMinify(text: string) {
  const scanner = createScanner(text, false), tokens: string[] = [];
  for (let kind = scanner.scan(); kind !== 17; kind = scanner.scan()) {
    if (kind <= 11) tokens.push(text.slice(scanner.getTokenOffset(), scanner.getTokenOffset() + scanner.getTokenLength()));
  }
  return tokens.join('');
}

function jsonClean(node: JsonNode, source: string): unknown {
  if (node.type === 'array') return node.children!.map(item => jsonClean(item, source));
  if (node.type === 'object') {
    const result = Object.create(null) as Record<string, unknown>;
    for (const { children } of node.children!) {
      const [name, item] = children!;
      if (Object.hasOwn(result, name.value)) throw new Error('El JSON contiene claves repetidas. Corrígelas antes de convertir.');
      result[name.value] = jsonClean(item, source);
    }
    return result;
  }
  if (node.type === 'number') {
    const raw = source.slice(node.offset, node.offset + node.length);
    if (/^-?\d+$/.test(raw) && !Number.isSafeInteger(node.value)) return BigInt(raw);
    if (!Number.isFinite(node.value)) throw new Error('El número supera la precisión disponible para la conversión.');
  }
  return node.value;
}

export function validateJson(text: string, comments: boolean): DataResult {
  const data = jsonData(text, comments);
  return data.error ? { error: data.error } : { root: jsonTree(data.root, text) };
}
export function formatJson(text: string, comments: boolean, minify: boolean) {
  const data = validateJson(text, comments);
  if (data.error) throw new Error(data.error.text);
  return minify ? jsonMinify(text) : applyEdits(text, jsonFormat(text, undefined, { tabSize: 2, insertSpaces: true, eol: '\n' }));
}
export function jsonValue(text: string, comments: boolean) {
  const data = jsonData(text, comments);
  if (data.error) throw new Error(data.error.text);
  return jsonClean(data.root, text);
}
