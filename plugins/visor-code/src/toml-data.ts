import { parse as parseToml, stringify as stringifyToml, TomlError, type TomlTable } from 'smol-toml';
import { objectTree } from './object-tree.ts';
import type { DataError, DataResult } from './data-types.ts';

const tomlRead = (text: string) => parseToml(text, { integersAsBigInt: 'asNeeded' });
function tomlValue(value: unknown) {
  if (!Array.isArray(value)) return stringifyToml(value as TomlTable);
  const snippet = stringifyToml({ valor: value } as TomlTable);
  return snippet.startsWith('valor = ') ? snippet.slice('valor = '.length).trimEnd() : snippet;
}

function tomlError(error: TomlError): DataError {
  const text = /redefin|duplicate|already defined/i.test(error.message) ? 'La clave o tabla ya está definida.'
    : /integer|float|number/i.test(error.message) ? 'Valor numérico TOML no válido.'
      : /expected|invalid|unexpected/i.test(error.message) ? 'Revisa la sintaxis de la clave, tabla o valor.'
        : 'El documento TOML no es válido en esta posición.';
  return { line: error.line || 1, column: error.column || 1, text };
}

export function validateToml(text: string): DataResult {
  try { return { root: objectTree(tomlRead(text), tomlValue) }; }
  catch (error) {
    if (error instanceof TomlError) return { error: tomlError(error) };
    throw error;
  }
}
export function formatToml(text: string) {
  const data = validateToml(text);
  if (data.error) throw new Error(data.error.text);
  return stringifyToml(tomlRead(text));
}
