import { sign } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { updateKey } from '../src/main/update-key.ts';
import { isFromPublisher, type Release, signedContent } from '../src/main/update-signature.ts';

export const keyFile = process.env.MELLOW_UPDATE_KEY ?? path.join(os.homedir(), '.mellow', 'update-key.pem');

export async function signUpdate(manifest: string, privateKey: string): Promise<Release & { signature: string }> {
  const { load } = createRequire(createRequire(import.meta.url).resolve('electron-updater'))('js-yaml');
  const text = (await readFile(manifest, 'utf8')).replace(/^signature: .*\n/m, '');
  const release: Release = load(text);
  const signature = sign(null, signedContent(release), privateKey).toString('base64');
  await writeFile(manifest, `${text}signature: ${signature}\n`);
  return { ...release, signature };
}

if (import.meta.main) for (const manifest of ['release/latest.yml', 'release/latest-linux.yml'].filter(existsSync)) {
  if (manifest.endsWith('linux.yml') && !/^files:\n\s+- url: \S+\.deb$/m.test(await readFile(manifest, 'utf8'))) throw new Error('The .deb package must come first: Mellow up to 0.31.4 compares an update only with the first file');
  const release = await signUpdate(manifest, await readFile(keyFile, 'utf8'));
  if (!isFromPublisher(release, updateKey)) throw new Error('The private key does not match src/main/update-key.ts');
  console.log(`Signed ${manifest}: ${release.version}`);
}
