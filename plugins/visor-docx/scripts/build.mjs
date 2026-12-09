import { build } from 'esbuild';
import { copyFile, mkdir, readFile } from 'node:fs/promises';

const manifest = JSON.parse(await readFile('manifest.json', 'utf8'));
if (manifest.apiVersion !== '1.0' || manifest.id !== 'visor.docx' || manifest.entry !== 'viewer.js' ||
    manifest.styles?.join() !== 'viewer.css' || manifest.extensions?.join() !== 'docx,doc,rtf' ||
    manifest.mimeTypes?.join() !== 'application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,application/rtf,text/rtf' ||
    manifest.capabilities?.join() !== 'read,write,search,print,export' || manifest.backend !== null ||
    !manifest.name || !manifest.description || !manifest.author || !/^\d+\.\d+\.\d+$/.test(manifest.version)) {
  throw new Error('Manifiesto DOCX inválido');
}
await mkdir('dist', { recursive: true });
await Promise.all([
  copyFile('manifest.json', 'dist/manifest.json'),
  copyFile('src/viewer.css', 'dist/viewer.css'),
  build({ entryPoints: ['src/viewer.ts'], outfile: 'dist/viewer.js',
    bundle: true, minify: true, format: 'esm', target: ['chrome120', 'safari17'] }),
]);
