import { build } from 'esbuild';
import { cp, mkdir, readFile } from 'node:fs/promises';

const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
if (manifest.apiVersion !== '1.0' || manifest.id !== 'visor.pdf' ||
    manifest.entry !== 'viewer.js' || manifest.styles?.join() !== 'viewer.css' ||
    !/^\d+\.\d+\.\d+$/.test(manifest.version) ||
    manifest.extensions?.join() !== 'pdf' || manifest.mimeTypes?.join() !== 'application/pdf' ||
    manifest.capabilities?.join() !== 'read,write,search,print' || manifest.backend !== null ||
    !manifest.name || !manifest.description || !manifest.author) {
  throw new Error('Manifiesto PDF inválido');
}

await mkdir('dist', { recursive: true });
await Promise.all([
  build({ entryPoints: ['src/viewer.ts'], outfile: 'dist/viewer.js', bundle: true,
    format: 'esm', target: ['chrome120', 'safari17'], minify: true }),
  cp('manifest.json', 'dist/manifest.json'),
  cp('src/viewer.css', 'dist/viewer.css'),
  cp('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', 'dist/pdf.worker.mjs'),
  cp('node_modules/pdfjs-dist/cmaps', 'dist/cmaps', { recursive: true }),
  cp('node_modules/pdfjs-dist/standard_fonts', 'dist/standard_fonts', { recursive: true }),
]);
