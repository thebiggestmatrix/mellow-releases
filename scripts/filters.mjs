import { transform } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildDangers, downloadHosts, pack, releaseSources } from '../src/main/danger-lists.ts';
import { downloadLists } from '../src/main/filter-lists.ts';

const get = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response;
};

async function packScripts() {
  const { tag_name: version } = await (await get('https://api.github.com/repos/gorhill/uBlock/releases/latest')).json();
  if (!/^[\d.]+$/.test(version)) throw new Error(`Unexpected version: ${version}`);
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'mellow-ubo-'));
  try {
    await writeFile(path.join(cwd, 'ubo.tgz'), Buffer.from(await (await get(`https://github.com/gorhill/uBlock/archive/refs/tags/${version}.tar.gz`)).arrayBuffer()));
    execFileSync('tar', ['-xzf', 'ubo.tgz'], { cwd });
    const root = path.join(cwd, `uBlock-${version}`);
    const reader = path.resolve('scripts/ubo-resources.mjs');
    const output = execFileSync(process.execPath, ['--permission', `--allow-fs-read=${cwd}`, `--allow-fs-read=${reader}`, reader, root], { cwd, maxBuffer: 2 ** 26 });
    const { scripts, files } = JSON.parse(output);
    for (const script of scripts) {
      const { code } = await transform(script.content, { minifyWhitespace: true, legalComments: 'none' });
      script.content = Buffer.from(code.trim()).toString('base64');
    }
    await writeFile('filters/resources.json', JSON.stringify([...scripts, ...files]));
    await writeFile('filters/version.txt', version);
    await copyFile(path.join(root, 'LICENSE.txt'), 'filters/GPL-3.0.txt');
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

async function packDangers() {
  const [lists, ranking] = await Promise.all([downloadHosts(fetch, releaseSources), get('https://downloads.majestic.com/majestic_million.csv').then((response) => response.text())]);
  const popular = pack(ranking.split('\n', 300_001).slice(1).map((row) => row.split(',')[2]));
  if (popular.length < 290_000) throw new Error('Unusable list of popular sites');
  await Promise.all([writeFile('filters/popular.bin', popular), writeFile('filters/dangers.bin', buildDangers(lists, popular))]);
}

await mkdir('filters', { recursive: true });
const [lists] = await Promise.all([downloadLists(fetch), packScripts(), packDangers()]);
for (const [, modified] of lists.map(({ text }) => text).join('\n').matchAll(/^! Last modified: (.+)$/gm)) {
  if (!(Date.now() - Date.parse(modified) < 30 * 86_400_000)) throw new Error(`Outdated filter list: ${modified}`);
}
await writeFile('filters/lists.json', JSON.stringify(lists));
