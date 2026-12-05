import { loadData } from './load-data.ts';
import type { LanguageId } from './languages.ts';

export async function formatSource(text: string, language: LanguageId, minify = false) {
  if (['json', 'jsonc', 'xml', 'yaml', 'toml', 'svg'].includes(language)) {
    return (await loadData(language)).format(text, minify && language !== 'svg');
  }
  if (language === 'sql') {
    try {
      const { format } = await import('sql-formatter');
      return format(text, { tabWidth: 2, keywordCase: 'upper', linesBetweenQueries: 1 });
    } catch { throw new Error('No se pudo formatear el SQL. Revisa la sintaxis y el dialecto.'); }
  }
  const parser = language === 'html' ? 'html' : language === 'css' || language === 'scss' ? language :
    language === 'ts' || language === 'tsx' ? 'typescript' : 'babel';
  const plugins = parser === 'html' ? [import('prettier/plugins/html'), import('prettier/plugins/babel'),
    import('prettier/plugins/estree'), import('prettier/plugins/postcss'), import('prettier/plugins/typescript')]
    : parser === 'css' || parser === 'scss' ? [import('prettier/plugins/postcss')]
      : parser === 'typescript' ? [import('prettier/plugins/typescript'), import('prettier/plugins/estree')]
        : [import('prettier/plugins/babel'), import('prettier/plugins/estree')];
  try {
    const [{ format }, ...modules] = await Promise.all([import('prettier/standalone'), ...plugins] as const);
    return await format(text, { parser, plugins: modules.map(module => module.default), tabWidth: 2, printWidth: 100, endOfLine: 'lf',
      ...(language === 'tsx' ? { filepath: 'documento.tsx' } : {}),
    });
  } catch (error) {
    const position = (error as { loc?: { start?: { line?: number; column?: number } } }).loc?.start;
    throw new Error('No se pudo formatear. Revisa la sintaxis' + (position?.line ? ' en la línea ' + position.line : '') + '.');
  }
}
