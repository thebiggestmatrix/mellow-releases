import { verify } from 'node:crypto';

export type Release = { version: string; files: { sha512: string }[]; signature?: unknown };

export function signedContent({ version, files }: Release): Buffer {
  return Buffer.from(JSON.stringify(['mellow-update', version, ...files.map(({ sha512 }) => sha512)]));
}

export function isFromPublisher(release: Release, publicKey: string): boolean {
  const { signature, files } = release;
  if (typeof signature !== 'string' || !Array.isArray(files) || !files.length) return false;
  return verify(null, signedContent(release), publicKey, Buffer.from(signature, 'base64'));
}
