import { generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import { crc32, deflateRawSync } from 'node:zlib';
import { extensionId } from '../src/main/crx.ts';

export type File = { name: string; data?: Buffer | string; method?: number; attributes?: number; size?: number; flags?: number };

export function zip(files: File[]): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const { name, data = '', method = 8, attributes = 0, size, flags = 0 } of files) {
    const raw = Buffer.from(data);
    const packed = method === 8 ? deflateRawSync(raw) : raw;
    const title = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(title.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(flags, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt32LE(crc32(raw), 16);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(size ?? raw.length, 24);
    entry.writeUInt16LE(title.length, 28);
    entry.writeUInt32LE(attributes, 38);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, title, packed);
    directory.push(entry, title);
    offset += local.length + title.length + packed.length;
  }
  const listing = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(listing.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, listing, end]);
}

const varint = (value: number): Buffer => (value < 128 ? Buffer.from([value]) : Buffer.concat([Buffer.from([(value & 127) | 128]), varint(value >>> 7)]));
const field = (number: number, data: Buffer) => Buffer.concat([varint(number * 8 + 2), varint(data.length), data]);
const word = (value: number) => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value);
  return buffer;
};
export const author = generateKeyPairSync('rsa', { modulusLength: 2048 });
export const stranger = generateKeyPairSync('ec', { namedCurve: 'P-256' });
export const spki = ({ publicKey }: { publicKey: KeyObject }): Buffer => publicKey.export({ type: 'spki', format: 'der' });
export const id = extensionId(spki(author));

export function crx(archive: Buffer, { signers = [author] as { publicKey: KeyObject; privateKey: KeyObject }[], claimed = id, signedArchive = archive } = {}): Buffer {
  const rawId = Buffer.from([...claimed].map((letter) => (letter.charCodeAt(0) - 97).toString(16)).join(''), 'hex');
  const signed = field(1, rawId);
  const data = Buffer.concat([Buffer.from('CRX3 SignedData\0'), word(signed.length), signed, signedArchive]);
  const proofs = signers.map((key) => field(key.publicKey.asymmetricKeyType === 'rsa' ? 2 : 3, Buffer.concat([field(1, spki(key)), field(2, sign('sha256', data, key.privateKey))])));
  const header = Buffer.concat([...proofs, field(10_000, signed)]);
  return Buffer.concat([Buffer.from('Cr24'), word(3), word(header.length), header, archive]);
}
