import { build } from 'esbuild';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const zipCsp = {
  name: 'jszip-csp',
  setup(context) {
    // JSZip schedules function callbacks exclusively. Reject legacy string callbacks in its browser polyfill.
    context.onLoad({filter:/[\\/]jszip[\\/]dist[\\/]jszip\.min\.js$/}, async ({path}) => {
      const source = await readFile(path,'utf8');
      const legacy = '"function"!=typeof e&&(e=new Function(""+e));';
      if (!source.includes(legacy)) throw new Error('Revisa el planificador de JSZip antes de actualizar la dependencia.');
      return {contents:source.replace(legacy,'if(typeof e!=="function") throw new TypeError("El planificador requiere una función.");')};
    });
  },
};
await mkdir(new URL('dist/',root),{recursive:true});
await Promise.all([
  build({
    absWorkingDir:fileURLToPath(root),entryPoints:['src/viewer.ts'],
    outfile:'dist/viewer.js',bundle:true,minify:true,platform:'browser',
    format:'esm',target:['chrome120','safari17'],plugins:[zipCsp],loader:{'.css':'text'},
  }),
  copyFile(new URL('manifest.json',root),new URL('dist/manifest.json',root)),
  copyFile(new URL('src/viewer.css',root),new URL('dist/viewer.css',root)),
]);
const bundle = await readFile(new URL('dist/viewer.js',root),'utf8');
if (/\b(?:new\s+Function|eval|scrollIntoView)\s*\(/.test(bundle)) {
  throw new Error('El compilado contiene una API no permitida.');
}
