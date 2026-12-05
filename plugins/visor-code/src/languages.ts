import type { Extension } from '@codemirror/state';
import { StreamLanguage, type StreamParser } from '@codemirror/language';
import { basename } from './contract.ts';
import { batchMode, simpleFold } from './source-modes.ts';

export interface Language {
  label: string;
  family: 'text' | 'data' | 'web' | 'source';
  syntax: () => Extension | Promise<Extension>;
}
const lang = (label: string, family: Language['family'], syntax: Language['syntax']): Language => ({ label, family, syntax });
const stream = (parser: StreamParser<unknown>, sections = false): Extension => [StreamLanguage.define(parser), simpleFold(sections)];
const properties = () => import('@codemirror/legacy-modes/mode/properties').then(m => stream(m.properties, true));
const javascript = (config?: Parameters<typeof import('@codemirror/lang-javascript')['javascript']>[0]) =>
  () => import('@codemirror/lang-javascript').then(m => m.javascript(config));
const cpp = () => import('@codemirror/lang-cpp').then(m => m.cpp());
const xml = () => import('@codemirror/lang-xml').then(m => m.xml());
export const languages = {
  txt: lang('Texto plano', 'text', simpleFold), log: lang('Registro', 'text', simpleFold),
  ini: lang('INI', 'text', properties), properties: lang('Configuración', 'text', properties),
  json: lang('JSON', 'data', () => import('@codemirror/lang-json').then(m => m.json())),
  jsonc: lang('JSON con comentarios', 'data', () => import('@codemirror/lang-javascript').then(m => m.javascriptLanguage.configure({ top: 'SingleExpression' }))),
  xml: lang('XML', 'data', xml), yaml: lang('YAML', 'data', () => import('@codemirror/lang-yaml').then(m => m.yaml())),
  toml: lang('TOML', 'data', () => import('@codemirror/legacy-modes/mode/toml').then(m => stream(m.toml, true))),
  html: lang('HTML', 'web', () => import('@codemirror/lang-html').then(m => m.html())), svg: lang('SVG', 'web', xml),
  js: lang('JavaScript', 'source', javascript()), jsx: lang('JSX', 'source', javascript({ jsx: true })),
  ts: lang('TypeScript', 'source', javascript({ typescript: true })),
  tsx: lang('TSX', 'source', javascript({ typescript: true, jsx: true })),
  py: lang('Python', 'source', () => import('@codemirror/lang-python').then(m => m.python())),
  rs: lang('Rust', 'source', () => import('@codemirror/lang-rust').then(m => m.rust())),
  css: lang('CSS', 'source', () => import('@codemirror/lang-css').then(m => m.css())),
  scss: lang('SCSS', 'source', () => import('@codemirror/legacy-modes/mode/sass').then(m => stream(m.sass))),
  sql: lang('SQL', 'source', () => import('@codemirror/lang-sql').then(m => m.sql())),
  java: lang('Java', 'source', () => import('@codemirror/lang-java').then(m => m.java())),
  c: lang('C', 'source', cpp), cpp: lang('C++', 'source', cpp),
  cs: lang('C#', 'source', () => import('@codemirror/legacy-modes/mode/clike').then(m => stream(m.csharp))),
  go: lang('Go', 'source', () => import('@codemirror/legacy-modes/mode/go').then(m => stream(m.go))),
  php: lang('PHP', 'source', () => import('@codemirror/lang-php').then(m => m.php())),
  sh: lang('Shell', 'source', () => import('@codemirror/legacy-modes/mode/shell').then(m => stream(m.shell))),
  ps1: lang('PowerShell', 'source', () => import('@codemirror/legacy-modes/mode/powershell').then(m => stream(m.powerShell))),
  bat: lang('Windows Batch', 'source', () => [batchMode(), simpleFold()]),
} satisfies Record<string, Language>;
export type LanguageId = keyof typeof languages;
const aliases: Record<string, LanguageId> = {
  yml: 'yaml', htm: 'html', mjs: 'js', cjs: 'js', h: 'c', hpp: 'cpp', cmd: 'bat', cfg: 'ini', conf: 'ini', env: 'properties',
};
export function detectLanguage(path: string): LanguageId {
  const name = basename(path).toLowerCase();
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '';
  return Object.hasOwn(languages, ext) ? ext as LanguageId : Object.hasOwn(aliases, ext) ? aliases[ext] : 'txt';
}
export const formatable = (id: LanguageId) => ['json', 'jsonc', 'xml', 'yaml', 'toml', 'html', 'svg', 'css', 'scss', 'sql', 'js', 'jsx', 'ts', 'tsx'].includes(id);
