import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const mellow = `Mellow, GPL-3.0-or-later, source: https://github.com/thebiggestmatrix/Mellow
The song in the tour is by thebiggestmatrix, CC BY-SA 4.0. The name and logo of Mellow are reserved.
The text of the GPL is below.`;

const describeLists = async (version) => `Filter lists and page scripts, separate data files under their own licences

EasyList and EasyPrivacy, https://easylist.to/, licence: https://easylist.to/pages/licence.html
uBlock Origin filters, https://github.com/uBlockOrigin/uAssets, licence: https://github.com/uBlockOrigin/uAssets/blob/master/LICENSE
uBlock Origin ${version} page scripts and stand-ins, GPL-3.0, source: https://github.com/gorhill/uBlock/tree/${version}
Brave Unbreak, https://github.com/brave/adblock-lists, MPL-2.0

Lists of dangerous sites, stored as shortened SHA-256 values

CERT Polska warning list, https://cert.pl/lista-ostrzezen/
Phishing.Database, https://github.com/Phishing-Database/Phishing.Database, MIT, Copyright (c) 2018-2026 Mitchell Krog and Nissar Chababy
destroylist, https://github.com/phishdestroy/destroylist, MIT, Copyright (c) 2019 PhishDestroy
Popular sites left out of these lists come from The Majestic Million, https://majestic.com/reports/majestic-million, CC BY 3.0

${(await readFile('filters/GPL-3.0.txt', 'utf8')).trim()}`;

export async function describeLicenses(files) {
  const lists = await describeLists((await readFile('filters/version.txt', 'utf8')).trim());
  const folders = new Set(files.map((file) => file.match(/^node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0]).filter(Boolean));
  const texts = new Map();
  for (const folder of [...folders].sort()) {
    const { name, version, license, homepage, repository } = JSON.parse(await readFile(path.join(folder, 'package.json'), 'utf8'));
    const file = (await readdir(folder)).find((entry) => /^licen[sc]e/i.test(entry));
    if (!file && !license) throw new Error(`No licence in ${folder}`);
    const text = file ? (await readFile(path.join(folder, file), 'utf8')).trim() : `Licence: ${license}. The package ships no licence text of its own.`;
    const source = repository?.url ?? repository ?? homepage ?? `https://www.npmjs.com/package/${name}`;
    texts.set(text, [...(texts.get(text) ?? []), `${name} ${version}, ${license}, ${source}`]);
  }
  for (const { names, text } of JSON.parse(await readFile('engine/licenses.json', 'utf8'))) texts.set(text, [...(texts.get(text) ?? []), ...names]);
  return [mellow, lists, ...[...texts].map(([text, packages]) => `${packages.join('\n')}\n\n${text}`)].join(`\n\n${'-'.repeat(72)}\n\n`);
}
