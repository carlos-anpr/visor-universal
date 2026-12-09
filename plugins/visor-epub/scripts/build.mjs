import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';

await mkdir('dist', { recursive: true });
await Promise.all([
  build({
    entryPoints: ['src/viewer.ts'],
    outfile: 'dist/viewer.js',
    bundle: true,
    format: 'esm',
    minify: true,
    target: ['chrome120', 'safari17'],
    legalComments: 'none'
  }),
  copyFile('manifest.json', 'dist/manifest.json'),
  copyFile('src/viewer.css', 'dist/viewer.css')
]);
console.log('visor-epub compilado en dist/: manifest.json, viewer.js, viewer.css');
