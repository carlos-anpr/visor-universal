import type { LanguageId } from './languages.ts';
import { dataError } from './data-types.ts';
import type { DataResult } from './data-types.ts';

interface DataCodec {
  validate(text: string): DataResult;
  format(text: string, minify: boolean): string;
}

export async function loadData(id: LanguageId): Promise<DataCodec> {
  switch (id) {
    case 'json':
    case 'jsonc': {
      const { validateJson, formatJson } = await import('./json-data.ts');
      return { validate: text => validateJson(text, id === 'jsonc'), format: (text, minify) => formatJson(text, id === 'jsonc', minify) };
    }
    case 'yaml': {
      const { validateYaml, formatYaml } = await import('./yaml-data.ts');
      return { validate: validateYaml, format: formatYaml };
    }
    case 'toml': {
      const { validateToml, formatToml } = await import('./toml-data.ts');
      return { validate: validateToml, format: formatToml };
    }
    default: {
      const { validateXml, formatXmlData } = await import('./xml-data.ts');
      return { validate: validateXml, format: formatXmlData };
    }
  }
}

export async function validateText(text: string, id: LanguageId): Promise<DataResult> {
  try { return (await loadData(id)).validate(text); }
  catch (error) { return dataError(error); }
}

export async function convertText(text: string, id: 'json' | 'jsonc' | 'yaml') {
  if (id === 'yaml') return (await import('./yaml-data.ts')).yamlToJson(text);
  const [{ jsonValue }, { yamlDump }] = await Promise.all([import('./json-data.ts'), import('./yaml-data.ts')]);
  return yamlDump(jsonValue(text, id === 'jsonc'));
}
