import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { keyFile } from './sign-update.ts';

const { publicKey, privateKey } = generateKeyPairSync('ed25519', {
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
await mkdir(path.dirname(keyFile), { recursive: true });
await writeFile(keyFile, '', { flag: 'wx', mode: 0o600 });
if (process.platform === 'win32') execFileSync('icacls', [keyFile, '/inheritance:r', '/grant:r', `${os.userInfo().username}:F`]);
await writeFile(keyFile, privateKey);
await writeFile('src/main/update-key.ts', `export const updateKey = \`${publicKey}\`;\n`);
console.log(`Signing key: ${keyFile}\nBack it up in a safe place and never show it to anyone.`);
