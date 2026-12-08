// Compila el núcleo de parsing (sin UI) a un módulo Node para los tests.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/book.ts'],
  outfile: 'tests/.build/book.mjs',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node18',
  logLevel: 'warning'
});
