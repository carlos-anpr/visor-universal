import { build, context } from 'esbuild';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const uiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(uiRoot, 'src');
const distDir = path.join(uiRoot, 'dist');
const watch = process.argv.includes('--watch');

const buildOptions = {
  entryPoints: [path.join(srcDir, 'main.ts')],
  outfile: path.join(distDir, 'app.js'),
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  platform: 'browser',
  charset: 'utf8',
  sourcemap: watch ? 'inline' : false,
  minify: false,
  legalComments: 'none',
  logLevel: 'info',
  // Los módulos ES de los plugins se cargan en tiempo de ejecución desde
  // uvplugin://, por lo que esbuild no debe intentar resolverlos.
  logOverride: {
    'dynamic-import-without-literal': 'silent'
  }
};

async function copyStatic() {
  await mkdir(distDir, { recursive: true });
  await copyFile(path.join(srcDir, 'index.html'), path.join(distDir, 'index.html'));
  await copyFile(path.join(srcDir, 'theme-init.js'), path.join(distDir, 'theme-init.js'));
  await copyFile(path.join(srcDir, 'styles', 'app.css'), path.join(distDir, 'app.css'));
}

async function main() {
  await rm(distDir, { recursive: true, force: true });
  await mkdir(distDir, { recursive: true });
  await copyStatic();

  if (watch) {
    const ctx = await context(buildOptions);
    await ctx.watch();
    console.log('Vigilando cambios de la UI... (Ctrl+C para salir)');
  } else {
    await build(buildOptions);
    console.log('UI compilada en ui/dist: index.html, app.js y app.css');
  }
}

main().catch((error) => {
  console.error('Error compilando la UI:', error);
  process.exitCode = 1;
});
