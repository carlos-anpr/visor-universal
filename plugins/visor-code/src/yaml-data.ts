import { loadAll, dump, YAMLException, DEFAULT_SCHEMA, Type } from 'js-yaml';
import { objectTree } from './object-tree.ts';
import type { DataError, DataResult } from './data-types.ts';

const yamlInteger = new Type('tag:yaml.org,2002:int', {
  kind: 'scalar', resolve: value => value !== null && /^[+-]?(?:0b[01]+|0o[0-7]+|0x[0-9a-fA-F]+|[0-9]+)$/.test(value),
  construct(value) {
    const raw = String(value);
    const precise = (raw.startsWith('-') ? -1n : 1n) * BigInt(raw.replace(/^[+-]/, ''));
    return Number.isSafeInteger(Number(precise)) ? Number(precise) : precise;
  },
  predicate: value => typeof value === 'bigint' || (Number.isInteger(value) && !Object.is(value, -0)),
  represent: value => String(value),
});
const yamlSchema = DEFAULT_SCHEMA.extend({ implicit: [yamlInteger] });
export const yamlRead = (text: string) => loadAll(text, undefined, { schema: yamlSchema });
export const yamlDump = (value: unknown) => dump(value, { indent: 2, lineWidth: 100, schema: yamlSchema });

function yamlError(error: YAMLException): DataError {
  const reason = error.reason ?? '';
  const text = /duplicated mapping key/i.test(reason) ? 'La clave está duplicada.'
    : /indentation|end of the stream or a document separator/i.test(reason) ? 'Revisa la sangría o el separador entre documentos.'
      : /unidentified alias|alias node/i.test(reason) ? 'Alias YAML inválido o sin declarar.'
        : /unknown tag/i.test(reason) ? 'Etiqueta YAML desconocida.'
          : /unexpected end|end of the stream/i.test(reason) ? 'El documento YAML está incompleto.'
            : 'YAML no válido en esta posición. Revisa las claves, las secuencias y las comillas.';
  return { line: (error.mark?.line ?? 0) + 1, column: (error.mark?.column ?? 0) + 1, text };
}

export function validateYaml(text: string): DataResult {
  try {
    const documents = yamlRead(text);
    return { root: objectTree(documents.length <= 1 ? documents[0] ?? null : documents, yamlDump) };
  } catch (error) {
    if (error instanceof YAMLException) return { error: yamlError(error) };
    throw error;
  }
}
export function formatYaml(text: string) {
  const data = validateYaml(text);
  if (data.error) throw new Error(data.error.text);
  return yamlRead(text).map(yamlDump).join('---\n');
}
export function yamlToJson(text: string) {
  const docs = yamlRead(text);
  try {
    return JSON.stringify(docs.length <= 1 ? docs[0] ?? null : docs, (_key, value: unknown) => {
      if (typeof value === 'bigint' || (typeof value === 'number' && !Number.isFinite(value))) {
        throw new Error('El YAML contiene números fuera del rango seguro de JSON.');
      }
      return value;
    }, 2);
  } catch (error) {
    throw error instanceof TypeError ? new Error('El YAML contiene referencias circulares y JSON no puede representarlas.') : error;
  }
}
