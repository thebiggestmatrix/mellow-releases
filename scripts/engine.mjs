import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const cwd = 'engine';
const target = 'wasm32-unknown-unknown';
const cargo = (args, env) => execFileSync('cargo', args, { cwd, env: { ...process.env, ...env }, maxBuffer: 2 ** 28, stdio: ['ignore', 'pipe', 'inherit'] });
const home = process.env.CARGO_HOME ?? path.join(os.homedir(), '.cargo');
const outside = process.env.CARGO_TARGET_DIR ?? path.join(os.tmpdir(), 'mellow-engine');

const { packages, resolve } = JSON.parse(cargo(['metadata', '--format-version', '1', '--locked', '--filter-platform', target]));
cargo(['build', '--release', '--locked', '--target', target, '--target-dir', outside], {
  CARGO_ENCODED_RUSTFLAGS: [`--remap-path-prefix=${path.resolve(home)}=cargo`, `--remap-path-prefix=${path.resolve(cwd)}=engine`].join('\x1f'),
});
const engine = readFileSync(path.join(outside, target, 'release', 'mellow_blocker.wasm'));
if (engine.includes(os.userInfo().username)) throw new Error('The engine contains the name of this account');

const texts = new Map();
for (const { id, name, version, license, repository, manifest_path } of packages) {
  if (id === resolve.root) continue;
  const folder = path.dirname(manifest_path);
  const file = readdirSync(folder).filter((entry) => /^(licen[sc]e|copying|unlicense)/i.test(entry)).sort((a, b) => /mit/i.test(b) - /mit/i.test(a))[0];
  const text = file ? readFileSync(path.join(folder, file), 'utf8').replaceAll('\r\n', '\n').trim() : `Licence: ${license}. The package ships no licence text of its own.`;
  texts.set(text, [...(texts.get(text) ?? []), `${name} ${version}, ${license}, ${repository ?? `https://crates.io/crates/${name}`}`]);
}
writeFileSync('engine/licenses.json', JSON.stringify([...texts].map(([text, names]) => ({ names, text })), null, 1));
writeFileSync('engine/blocker.wasm', engine);
console.log(`engine/blocker.wasm: ${engine.length} B, ${packages.length - 1} libraries`);
