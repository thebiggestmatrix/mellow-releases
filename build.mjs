import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { describeLicenses } from './scripts/licenses.mjs';
import { buildFilters } from './src/main/filter-lists.ts';

if (!existsSync('filters/lists.json') || !existsSync('filters/dangers.bin')) await import('./scripts/filters.mjs');

const common = { bundle: true, target: 'es2024', logLevel: 'warning', legalComments: 'none', metafile: true };
const node = { ...common, platform: 'node', format: 'cjs', external: ['electron'], define: { 'import.meta.dirname': '__dirname', 'process.env.NODE_ENV': '"production"' }, outExtension: { '.js': '.cjs' }, outdir: 'dist' };

async function packFilters() {
  const [engine, lists] = await Promise.all([readFile('engine/blocker.wasm'), readFile('filters/lists.json', 'utf8')]);
  await Promise.all([
    writeFile('dist/filters.bin', buildFilters(new WebAssembly.Module(engine), JSON.parse(lists))),
    cp('engine/blocker.wasm', 'dist/blocker.wasm'),
    cp('filters/resources.json', 'dist/resources.json'),
    cp('filters/dangers.bin', 'dist/dangers.bin'),
    cp('filters/popular.bin', 'dist/popular.bin'),
  ]);
}

async function packExtensionBridge() {
  const name = 'chrome-extension-api.preload.js';
  const source = await readFile(`node_modules/electron-chrome-extensions/dist/${name}`, 'utf8');
  const quiet = source.replaceAll(/if \(true\) \{\s+console\.log\([^\n]+\);\s+\}/g, '');
  if (quiet.includes('if (true)') || quiet === source) throw new Error('The extension bridge still writes to the console');
  const changes = [
    ['Object.keys(apiDefinitions).forEach((key) => {', '[chrome, globalThis.browser].filter(Boolean).forEach((root) => Object.keys(apiDefinitions).forEach((key) => {'],
    ['chrome[apiName];', 'root[apiName];'],
    ['Object.defineProperty(chrome, apiName, {', 'Object.defineProperty(root, apiName, {'],
    ['openOptionsPage: invoke', 'onInstalled: new ExtensionEvent("runtime.onInstalled"),\n              openOptionsPage: invoke'],
    ['getAllInWindow: invoke', 'captureVisibleTab: invokeExtension2("tabs.captureVisibleTab"),\n              getAllInWindow: invoke'],
    ['        tabs: {\n          factory:', '        tabCapture: {\n          shouldInject: () => manifest.permissions?.includes("tabCapture"),\n          factory: () => ({ getMediaStreamId: invokeExtension2("tabCapture.getMediaStreamId") })\n        },\n        tabs: {\n          factory:'],
    ['});\n      delete globalThis.electron;\n      Object.freeze(chrome);', '}));\n      delete globalThis.electron;'],
  ];
  const complete = changes.reduce((text, [before, after]) => {
    if (text.split(before).length !== 2) throw new Error(`The extension bridge has changed: ${before}`);
    return text.replace(before, after);
  }, quiet);
  await writeFile(`dist/${name}`, complete);
}

async function packIcon() {
  const sizes = [16, 32, 48, 64, 128, 256];
  const images = await Promise.all(sizes.map((size) => readFile(`mellow-logo/png/icon-${size}.png`)));
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  images.forEach((image, index) => {
    const entry = 6 + 16 * index;
    header.writeUInt8(sizes[index] % 256, entry);
    header.writeUInt8(sizes[index] % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(image.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += image.length;
  });
  await writeFile('dist/icon.ico', Buffer.concat([header, ...images]));
}

await rm('dist', { recursive: true, force: true });
await mkdir('dist');
const [program, ui, reader, picker] = await Promise.all([
  build({
    ...node,
    entryPoints: {
      main: 'src/main/main.ts',
      'dangers-worker': 'src/main/dangers-worker.ts',
      'filters-worker': 'src/main/filters-worker.ts',
      'preload-ui': 'src/preload/ui.ts',
      'preload-page': 'src/preload/page.ts',
    },
  }),
  build({
    ...common,
    platform: 'browser',
    format: 'esm',
    entryPoints: ['src/ui/ui.ts', 'src/ui/style.css'],
    outdir: 'dist/ui',
    loader: { '.svg': 'text', '.woff2': 'file' },
    assetNames: 'fonts/[name]',
  }),
  build({ ...common, platform: 'browser', format: 'iife', globalName: 'readerCode', minify: true, entryPoints: ['src/reader/reader.ts'], outdir: 'dist' }),
  build({ ...common, platform: 'browser', format: 'iife', globalName: 'pickerCode', minify: true, entryPoints: ['src/picker/picker.ts'], outdir: 'dist' }),
  cp('src/ui/index.html', 'dist/ui/index.html'),
  cp('src/ui/mellow.mp3', 'dist/ui/mellow.mp3'),
  packExtensionBridge(),
  cp('mellow-logo/svg', 'dist/ui/logo', { recursive: true }),
  packIcon(),
  cp('mellow-logo/png/icon-256.png', 'dist/icon.png'),
  packFilters(),
]);
await writeFile('dist/licenses.txt', await describeLicenses([program, ui, reader, picker].flatMap(({ metafile }) => Object.keys(metafile.inputs))));
