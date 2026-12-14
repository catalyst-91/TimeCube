import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const project = dirname(fileURLToPath(import.meta.url));
const root = resolve(project, '..');
const source = join(root, 'ui');
const output = join(root, 'dist');
await mkdir(output, { recursive: true });
for (const entry of await readdir(source)) {
  if (entry === 'index.html' || entry.endsWith('.test.cjs')) continue;
  await cp(join(source, entry), join(output, entry), { recursive: true });
}

const original = await readFile(join(source, 'index.html'), 'utf8');
const scripts = [];
const document = original.replace(/<script src="([a-z-]+\.js)"><\/script>/g, (_, script) => {
  scripts.push(script);
  return '';
});
if (!scripts.includes('app.js') || !/<header>[\s\S]*?<\/header>/.test(document)) {
  throw new Error('The shared operator layout changed without updating the desktop shell');
}
await writeFile(join(output, 'index.html'), document
  .replace(/<header>[\s\S]*?<\/header>/, `<div id="desktop-shell" data-operator-scripts="${scripts.join(' ')}"></div>`)
  .replace('</body>', '<script type="module" src="desktop-shell.js"></script></body>'));
await build({
  entryPoints: [join(project, 'src', 'shell.tsx')],
  outfile: join(output, 'desktop-shell.js'),
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'linked',
  define: { 'process.env.NODE_ENV': '"production"' },
});
