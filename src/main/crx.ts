import { createHash, createPublicKey, verify } from 'node:crypto';
import { crc32, inflateRawSync } from 'node:zlib';
import { type Manifest, nameOf } from './extension-rules.ts';

const largestArchive = 300 * 1024 * 1024;
const mostFiles = 20_000;
const rsaProof = 2;
const ecdsaProof = 3;
const signedData = 10_000;
const reservedName = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

export class TooLarge extends Error {}
export class NotAnExtension extends Error {}

export function extensionId(key: Buffer): string {
  return createHash('sha256').update(key).digest('hex').slice(0, 32).replace(/./g, (digit) => String.fromCharCode(97 + parseInt(digit, 16)));
}

function readFields(message: Buffer): [number, Buffer][] {
  const fields: [number, Buffer][] = [];
  let at = 0;
  const readNumber = () => {
    let value = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      const byte = message.readUInt8(at++);
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
    }
    throw new Error('Extension header is damaged');
  };
  while (at < message.length) {
    const tag = readNumber();
    const size = readNumber();
    if ((tag & 7) !== 2 || at + size > message.length) throw new Error('Extension header is damaged');
    fields.push([Math.floor(tag / 8), message.subarray(at, at + size)]);
    at += size;
  }
  return fields;
}

function isSafePath(name: string): boolean {
  return name.length <= 200 && !/[\\:*?"<>|\u0000-\u001f]/.test(name) && name.split('/').every((part) => part !== '' && !/[. ]$/.test(part) && !reservedName.test(part));
}

export function readZip(archive: Buffer): Map<string, Buffer> {
  const end = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0) throw new Error('Extension archive is damaged');
  const count = archive.readUInt16LE(end + 10);
  if (count > mostFiles) throw new Error('Extension has too many files');
  const files = new Map<string, Buffer>();
  const taken = new Set<string>();
  let at = archive.readUInt32LE(end + 16);
  let total = 0;
  for (let index = 0; index < count; index++) {
    if (archive.readUInt32LE(at) !== 0x02014b50) throw new Error('Extension archive is damaged');
    const flags = archive.readUInt16LE(at + 8);
    const method = archive.readUInt16LE(at + 10);
    const checksum = archive.readUInt32LE(at + 16);
    const packedSize = archive.readUInt32LE(at + 20);
    const size = archive.readUInt32LE(at + 24);
    const nameSize = archive.readUInt16LE(at + 28);
    const type = (archive.readUInt32LE(at + 38) >>> 28) & 15;
    const start = archive.readUInt32LE(at + 42);
    const name = archive.toString('utf8', at + 46, at + 46 + nameSize);
    at += 46 + nameSize + archive.readUInt16LE(at + 30) + archive.readUInt16LE(at + 32);
    if (name.endsWith('/') && size === 0 && isSafePath(name.slice(0, -1))) continue;

    total += size;
    if (!isSafePath(name) || taken.has(name.toLowerCase()) || type === 10 || flags & 1 || (method !== 0 && method !== 8)) throw new Error(`Extension file is not allowed: ${name}`);
    if (total > largestArchive) throw new TooLarge('Extension is too large');
    if (archive.readUInt32LE(start) !== 0x04034b50) throw new Error('Extension archive is damaged');
    const from = start + 30 + archive.readUInt16LE(start + 26) + archive.readUInt16LE(start + 28);
    const packed = archive.subarray(from, from + packedSize);
    const data = method === 0 ? packed : inflateRawSync(packed, { maxOutputLength: Math.max(size, 1) });
    if (data.length !== size || crc32(data) !== checksum) throw new Error('Extension archive is damaged');
    taken.add(name.toLowerCase());
    files.set(name, data);
  }
  return files;
}

const isCrx = (file: Buffer) => file.toString('latin1', 0, 4) === 'Cr24';

export function openCrx(file: Buffer, id?: string): { files: Map<string, Buffer>; key: string; id: string } {
  if (!isCrx(file) || file.readUInt32LE(4) !== 3) throw new Error('This is not an extension');
  const headerEnd = 12 + file.readUInt32LE(8);
  if (headerEnd >= file.length) throw new Error('Extension header is damaged');
  const fields = readFields(file.subarray(12, headerEnd));
  const signed = fields.find(([number]) => number === signedData)?.[1] ?? Buffer.alloc(0);
  const claimed = readFields(signed).find(([number]) => number === 1)?.[1].toString('hex') ?? '';
  const owner = claimed.replace(/./g, (digit) => String.fromCharCode(97 + parseInt(digit, 16)));
  if (id !== undefined && owner !== id) throw new Error('Extension belongs to someone else');
  const size = Buffer.alloc(4);
  size.writeUInt32LE(signed.length);
  const archive = file.subarray(headerEnd);
  const data = Buffer.concat([Buffer.from('CRX3 SignedData\0'), size, signed, archive]);
  for (const [number, proof] of fields) {
    if (number !== rsaProof && number !== ecdsaProof) continue;
    const { 1: key, 2: signature } = Object.fromEntries(readFields(proof)) as Record<number, Buffer | undefined>;
    if (!key || !signature || extensionId(key) !== owner) continue;
    if (!verify('sha256', data, createPublicKey({ key, format: 'der', type: 'spki' }), signature)) break;
    return { files: readZip(archive), key: key.toString('base64'), id: owner };
  }
  throw new Error('Extension is not signed by its author');
}

export function manifestIn(files: Map<string, Buffer>): Manifest {
  const text = files.get('manifest.json')?.toString('utf8');
  if (text === undefined) throw new NotAnExtension('There is no manifest');
  const manifest = JSON.parse(text.replace(/^\uFEFF/, '')) as Manifest | null;
  if (typeof manifest !== 'object' || manifest === null) throw new Error('Extension manifest is damaged');
  return manifest;
}

export function openPackage(file: Buffer): { id: string; files: Map<string, Buffer>; manifest: Manifest; isSigned: boolean } {
  if (isCrx(file)) {
    const { files, key, id } = openCrx(file);
    return { id, files, manifest: { ...manifestIn(files), key }, isSigned: true };
  }
  if (file.toString('latin1', 0, 2) !== 'PK') throw new NotAnExtension('This is not an archive');
  const files = readZip(file);
  const manifest = manifestIn(files);
  const name = nameOf(manifest, manifest.default_locale ?? 'en', (each) => files.get(each)?.toString('utf8'));
  const claimed = typeof manifest.key === 'string' && /^[\w+/\s]+=*\s*$/.test(manifest.key) ? Buffer.from(manifest.key, 'base64') : Buffer.alloc(0);
  const key = claimed.length ? claimed : Buffer.from(`mellow-file:${name}`);
  return { id: extensionId(key), files, manifest: { ...manifest, key: key.toString('base64') }, isSigned: false };
}
