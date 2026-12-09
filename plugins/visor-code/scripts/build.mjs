import { build } from 'esbuild';
import { copyFile, mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const absWorkingDir = fileURLToPath(new URL('../', import.meta.url));
const file = path => new URL('../' + path, import.meta.url);
const bundle = { absWorkingDir, bundle: true, minify: true, platform: 'browser', target: ['chrome120', 'safari17'] };
const internalScroll = {
  name: 'codemirror-internal-scroll',
  setup(context) {
    context.onLoad({ filter: /[\\/]@codemirror[\\/]view[\\/]dist[\\/]index\.js$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8');
      // CodeMirror ya desplazó su scroller antes de intentar este fallback para teclados móviles.
      const start = source.indexOf('        // On mobile browsers, the visual viewport');
      const end = source.indexOf('\n    }\n    lineHasWidget(', start);
      if (start < 0 || end < 0 || !source.slice(start, end).includes('line.dom.scrollIntoView(')) {
        throw new Error('Revisa el desplazamiento de CodeMirror antes de actualizar la dependencia.');
      }
      return { contents: source.slice(0, start) + source.slice(end) };
    });
  },
};
const dist = fileURLToPath(file('dist'));
const chunks = fileURLToPath(file('dist/chunks'));
if (dirname(chunks) !== dist) throw new Error('Ruta de chunks inválida.');
await rm(chunks, { recursive: true, force: true });
const worker = await build({ ...bundle, entryPoints: ['src/search-worker.ts'], format: 'iife', write: false });
await mkdir(file('dist/'), { recursive: true });
await Promise.all([
  build({ ...bundle, entryPoints: ['src/viewer.ts'], outdir: 'dist', format: 'esm',
    splitting: true, chunkNames: 'chunks/[name]-[hash]',
    define: { __UV_CODE_SEARCH_WORKER__: JSON.stringify(worker.outputFiles[0].text) },
    plugins: [internalScroll],
  }),
  copyFile(file('manifest.json'), file('dist/manifest.json')),
  ...['viewer.css', 'preview-shell.html', 'preview-shell.js'].map(name => copyFile(file('src/' + name), file('dist/' + name))),
]);
