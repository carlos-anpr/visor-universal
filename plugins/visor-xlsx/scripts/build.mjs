import { build } from 'esbuild';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const absWorkingDir = fileURLToPath(new URL('../', import.meta.url));
const file = path => new URL('../' + path, import.meta.url);
const csp = {
  name: 'exceljs-csp',
  setup(context) {
    // CSV and TSV use the worksheet model without the ExcelJS format readers and writers.
    context.onLoad({ filter: /[\\/]exceljs[\\/]lib[\\/]doc[\\/]workbook\.js$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8');
      const codecs = /const XLSX = require\('\.\.\/xlsx\/xlsx'\);\s*const CSV = require\('\.\.\/csv\/csv'\);/;
      if (!codecs.test(source)) throw new Error('Revisa la separación del modelo de hojas de ExcelJS.');
      return { contents: source.replace(codecs, 'class XLSX { constructor() { throw new Error("Usa el códec del archivo para guardar el libro."); } } const CSV = XLSX;') };
    });
    context.onResolve({ filter: /^crypto$/ }, args => {
      if (/[\\/]exceljs[\\/]lib[\\/]utils[\\/]encryptor\.js$/.test(args.importer)) {
        return { path: args.path, namespace: 'excel-model' };
      }
    });
    context.onLoad({ filter: /.*/, namespace: 'excel-model' }, () => ({
      contents: 'module.exports = { getHashes() { return []; } };',
    }));
    context.onLoad({ filter: /exceljs\.min\.js$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8');
      const stringCallback = '"function"!=typeof e&&(e=new Function(""+e));';
      if (!source.includes(stringCallback)) throw new Error('Revisa el polyfill de setImmediate de ExcelJS.');
      return { contents: source.replace(stringCallback, 'if(typeof e!=="function")throw new TypeError("Se requiere una función");') };
    });
  },
};
const dist = fileURLToPath(file('dist'));
const chunks = fileURLToPath(file('dist/chunks'));
if (dirname(chunks) !== dist) throw new Error('Ruta de chunks inválida.');
await rm(chunks, { recursive: true, force: true });
await mkdir(file('dist/'), { recursive: true });
await Promise.all([
  build({
    absWorkingDir, entryPoints: ['src/viewer.ts'], outdir: 'dist',
    bundle: true, format: 'esm', splitting: true, chunkNames: 'chunks/[name]-[hash]',
    platform: 'browser', target: ['chrome120', 'safari17'], minify: true,
    plugins: [csp],
  }),
  copyFile(file('manifest.json'), file('dist/manifest.json')),
  Promise.all([readFile(file('src/viewer.css'), 'utf8'), readFile(file('src/analytics.css'), 'utf8')])
    .then(parts => writeFile(file('dist/viewer.css'), parts.join('\n'))),
]);
