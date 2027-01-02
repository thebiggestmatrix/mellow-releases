import { verify } from 'node:crypto';

const safeFolder = '/var/cache/mellow-update';
const fileName = /^Mellow-[\w.-]+\.(exe|deb|rpm)$/;

export type Release = { version: string; files: { url: string; sha512: string }[]; signature?: unknown };

export function signedContent({ version, files }: Pick<Release, 'version'> & { files: { sha512: string }[] }): Buffer {
  return Buffer.from(JSON.stringify(['mellow-update', version, ...files.map(({ sha512 }) => sha512)]));
}

export function isFromPublisher(release: Release, publicKey: string): boolean {
  const { signature, files } = release;
  if (typeof signature !== 'string' || !Array.isArray(files) || !files.length) return false;
  if (!files.every(({ url }) => fileName.test(url))) return false;
  return verify(null, signedContent(release), publicKey, Buffer.from(signature, 'base64'));
}

export function checkedInstall(command: string[], installer: string, sha512: string): string[] {
  if (!command.includes(installer)) return command;
  if (installer.includes("'")) throw new Error(`The path of the update cannot be used: ${installer}`);
  const copy = `${safeFolder}/package.${installer.split('.').at(-1)}`;
  const install = command.map((part) => (part === installer ? copy : part)).join(' ');
  const clean = `rm -rf ${safeFolder}`;
  return [`(${clean} && mkdir -m 700 ${safeFolder} && cp ${installer} ${copy} && sha512sum ${copy} | grep -q ^${Buffer.from(sha512, 'base64').toString('hex')} && ${install}) && ${clean} || (${clean}; false)`];
}
