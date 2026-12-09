import { build } from 'esbuild';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, resolve, dirname } from 'node:path';
import postcss from 'postcss';

const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
if (manifest.apiVersion !== '1.0' || manifest.id !== 'visor.md' || manifest.entry !== 'viewer.js' ||
    manifest.styles?.join() !== 'viewer.css' || manifest.extensions?.join() !== 'md,markdown,mdown,mkd' ||
    manifest.mimeTypes?.join() !== 'text/markdown' || manifest.capabilities?.join() !== 'read,write,search,print,export' ||
    manifest.backend !== null || !manifest.name || !manifest.author || !manifest.description ||
    !/^\d+\.\d+\.\d+$/.test(manifest.version)) throw new Error('Manifiesto Markdown inválido');

const katexDir = 'node_modules/katex/dist';
const dist = resolve('dist');
const chunks = resolve(dist, 'chunks');
if (dirname(chunks) !== dist) throw new Error('Ruta de chunks inválida.');
await rm(chunks, { recursive: true, force: true });
const katex = postcss.parse(await readFile(katexDir + '/katex.css', 'utf8'));
const fonts = new Set();
katex.walkRules(rule => {
  rule.selectors = rule.selectors.map(selector => '.uvmd-markdown-body ' + selector);
});
katex.walkDecls(declaration => {
  if (declaration.prop === 'font-family') declaration.value = declaration.value.replaceAll('KaTeX_', 'UVMD_KaTeX_');
  if (declaration.prop !== 'src' || declaration.parent.type !== 'atrule' || declaration.parent.name !== 'font-face') return;
  const font = /url\((fonts\/[^)]+\.woff2)\)/.exec(declaration.value)?.[1];
  if (!font) throw new Error('Fuente KaTeX sin WOFF2');
  fonts.add(font);
  declaration.value = 'url(./' + font + ') format("woff2")';
});

await mkdir('dist/fonts', { recursive: true });
const exportFonts = new Map(await Promise.all([...fonts].map(async font => {
  const bytes = await readFile(katexDir + '/' + font);
  await copyFile(katexDir + '/' + font, 'dist/fonts/' + basename(font));
  return ['./' + font, 'data:font/woff2;base64,' + bytes.toString('base64')];
})));
const [uiCss, mdCss] = await Promise.all(['src/viewer.css', 'src/markdown.css'].map(path => readFile(path, 'utf8')));
const katexCss = katex.toString();
const exportCss = mdCss + katexCss.replace(/url\((\.\/fonts\/[^)]+)\)/g,
  (_, file) => 'url(' + exportFonts.get(file) + ')') +
  'body{margin:0;color:#1f2328;background:#fff}.uvmd-export .uvmd-markdown-body{min-height:100vh}' +
  '@media print{body{margin:0}.uvmd-export .uvmd-markdown-body{padding:0;max-width:none;min-height:0}}';

await Promise.all([
  writeFile('dist/viewer.css', uiCss + '\n' + mdCss + '\n' + katexCss),
  copyFile('manifest.json', 'dist/manifest.json'),
  build({
    entryPoints: ['src/viewer.ts'], outdir: 'dist', bundle: true, minify: true,
    format: 'esm', splitting: true, chunkNames: 'chunks/[name]-[hash]', target: ['chrome120', 'safari17'],
    plugins: [{ name: 'export-css', setup(builder) {
      builder.onResolve({ filter: /^virtual:export-css$/ }, args => ({ path: args.path, namespace: 'inline-css' }));
      builder.onLoad({ filter: /.*/, namespace: 'inline-css' }, () => ({ contents: exportCss, loader: 'text' }));
    } }],
  }),
]);
