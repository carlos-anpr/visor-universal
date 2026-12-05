import { formatJson, jsonValue, validateJson } from './json-data.ts';
import { formatYaml, validateYaml, yamlDump, yamlToJson } from './yaml-data.ts';
import { formatToml, validateToml } from './toml-data.ts';
import { formatXmlData, validateXml } from './xml-data.ts';
import { dataError } from './data-types.ts';
import type { DataResult } from './data-types.ts';
import type { LanguageId } from './languages.ts';

export { jsonData } from './json-data.ts';
export { yamlRead } from './yaml-data.ts';

export function validateData(text: string, id: LanguageId): DataResult {
  try {
    switch (id) {
      case 'json': case 'jsonc': return validateJson(text, id === 'jsonc');
      case 'yaml': return validateYaml(text);
      case 'toml': return validateToml(text);
      default: return validateXml(text);
    }
  } catch (error) { return dataError(error); }
}

export function transformData(text: string, id: LanguageId, minify = false): string {
  switch (id) {
    case 'json': case 'jsonc': return formatJson(text, id === 'jsonc', minify);
    case 'yaml': return formatYaml(text);
    case 'toml': return formatToml(text);
    case 'xml': return formatXmlData(text, minify);
    default: {
      const data = validateData(text, id);
      if (data.error) throw new Error(data.error.text);
      return text;
    }
  }
}

export function convertData(text: string, id: 'json' | 'jsonc' | 'yaml') {
  return id === 'yaml' ? yamlToJson(text) : yamlDump(jsonValue(text, id === 'jsonc'));
}
